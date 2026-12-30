import { constants } from "node:fs";
import {
  access,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { exchangePaths } from "../platform/exchange";
import { syncDirectory } from "../update/durable-file";
import type { ProcessRunner } from "../update/self-check";
import { serviceEnvironment } from "../update/service-control";
import { observePaymentCards } from "./payment-cards";
import type { CdpConnection } from "./people/cdp";
import { type BrowserCookie, sweptCookie } from "./people/cookies";
import {
  holdsPackagedExtension,
  packagedExtensionPolicyPath,
} from "./people/extension-package";
import {
  type BrowserBuild,
  browserDirectory,
  browserProfileDirectory,
  failedProfileDirectory,
  lockBrowser,
  profileCopyDirectory,
  unfinishedCopyDirectory,
} from "./profile";
import {
  type BrowserLocalEntry,
  browserMainPid,
  browserPolicyGaps,
  browserPolicyPathOf,
  browserUnit,
  browserVersionOf,
  type EnvironmentBrowser,
  type EnvironmentBrowserObservation,
  environmentBrowserBuild,
  environmentExtension,
  ordinaryChrome,
} from "./units";

/** The change of the Chrome an Environment's browser is (`BrowserBuild`, F38's
 * addendum of 2026-12-29), `lazurio browser build`. It closes every window, so
 * nothing else does it: not a release, not the package's installation, not
 * `lazurio update`. What it must not lose are the sign-ins, so its order is:
 *
 * 1. The browser closes on its own `Browser.close`. Chrome for Testing 156 to
 *    158 stopped by a signal loses about the last 30 s of cookies and storage.
 * 2. The whole profile is copied next to it and compared, while nothing runs
 *    on it.
 * 3. The other build's unit is written and started over the profile itself.
 * 4. The checks: this browser answers and runs in its unit, has the Lazurio
 *    extension of this release, keeps the pages of a Lazurio account blocked
 *    and lost no lasting cookie. It may start once more before they count.
 * 5. When one does not hold, the copy goes back first and the earlier unit
 *    second: an older Chrome over a profile that a newer one changed deletes
 *    data and signs the Google accounts out (measured, #978).
 *
 * A browser that runs the build already gets the newer version the system has
 * brought since its start: it closes, starts and is checked. There is no copy
 * then, because the earlier program of the package is gone.
 *
 * Whatever cuts it off, a kill or a loss of power, the profile stays whole
 * and the unit says which build opens it at the next start: until step 3 the
 * earlier one over the profile it left, from step 3 the other one. Nothing has
 * to be resumed: `lazurio update` or this command again starts it.
 * `lockBrowser` keeps `install` and `update` away meanwhile. */

/** The first ordinary Chrome this was tried with; 158 does not read the
 * storage Chrome for Testing writes. */
const firstOrdinaryMajor = 159;

export type BuildHost = Readonly<{
  home: string;
  env: Readonly<Record<string, string | undefined>>;
  run: ProcessRunner;
  /** The gateway's entry for this browser (`BrowserEntry`): with it the
   * browser needs the policy of the blocked pages. */
  local: BrowserLocalEntry | undefined;
  /** Writes a build's units and starts them (`convergeBrowserUnits`). */
  converge: (build: BrowserBuild) => Promise<EnvironmentBrowser>;
  /** Doctor's look at the browser (`observeEnvironmentBrowser`). */
  observe: () => Promise<EnvironmentBrowserObservation>;
  connect: () => Promise<CdpConnection>;
  /** Whether the Environment is public (`readViewPublic`). */
  isPublic: () => Promise<boolean>;
  progress: (line: string) => void;
  /** Reads a file outside the home directory: a managed policy. */
  read?: (path: string) => Promise<string>;
  /** The running processes, each with its parent. */
  processes?: () => Promise<ReadonlyMap<number, number>>;
  /** The program a process runs. */
  programOf?: (pid: number) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  /** A clock in milliseconds. */
  now?: () => number;
  lockTimeoutMs?: number;
}>;

export type BuildReport = Readonly<{
  /** The build that runs when the command ends; when none runs, the unit's. */
  build: BrowserBuild;
  /** The running browser's version; null when it does not answer. */
  version: string | null;
  /** The build asked for and its version on disk. */
  target: BrowserBuild | null;
  targetVersion: string | null;
  outcome: /** Nothing was asked: what runs. */
    | "current"
    /** It runs that build already and every check holds. */
    | "unchanged"
    /** Everything is ready; without `confirm` nothing was done. */
    | "ready"
    /** Nothing was done: `reasons` say what is missing. */
    | "refused"
    | "changed"
    /** The same build, now in the newer version that was on disk. */
    | "updated"
    /** The earlier browser runs again over its own profile. */
    | "returned"
    /** A check of the running browser does not hold, or the return failed. */
    | "failed";
  reasons: readonly string[];
  /** The open pages the change closes or closed. */
  pages: number | null;
}>;

const lockMs = 30_000;
const closeMs = 30_000;
const stopMs = 120_000;
const copyMs = 15 * 60_000;
/** How long a started browser may take until every check holds, and how long
 * when it had to start once more. */
const readyMs = 20_000;
const secondReadyMs = 60_000;
/** Chrome looks at its Google accounts after its start and may sign one out
 * then, so the cookies are counted again this long after the other checks. */
const settleMs = 15_000;

/** Doctor's findings that say nothing about the build. */
const aside = new Set([
  "browser-holder-unreadable",
  "browser-restart-due",
  "browser-updates-missing",
  "browser-profile-copy-left",
]);

const major = (version: string) => Number.parseInt(version, 10);
/** Below, at or above zero, as the first version is older, the same or newer. */
const compareVersions = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true });

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The running processes from `/proc`, without those that only wait to be
 * collected. The name in `stat` may hold spaces and parentheses. */
async function runningProcesses(): Promise<ReadonlyMap<number, number>> {
  const found = new Map<number, number>();
  await Promise.all(
    (await readdir("/proc")).map(async (name) => {
      if (!/^\d+$/.test(name)) return;
      const stat = await readFile(`/proc/${name}/stat`, "utf8").catch(() => "");
      const [state, parent] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      if (parent !== undefined && state !== "Z")
        found.set(Number(name), Number(parent));
    }),
  );
  return found;
}

/** A process and everything below it. */
function treeOf(parents: ReadonlyMap<number, number>, root: number) {
  const tree = new Set([root]);
  for (let size = 0; size !== tree.size; ) {
    size = tree.size;
    for (const [pid, parent] of parents) if (tree.has(parent)) tree.add(pid);
  }
  return tree;
}

const missing = async (path: string) =>
  access(path).then(
    () => false,
    () => true,
  );

export async function browserBuild(
  target: BrowserBuild | null,
  confirm: boolean,
  host: BuildHost,
): Promise<BuildReport> {
  const read = host.read ?? ((path: string) => readFile(path, "utf8"));
  const processes = host.processes ?? runningProcesses;
  const programOf =
    host.programOf ?? ((pid: number) => readlink(`/proc/${pid}/exe`));
  const sleep = host.sleep ?? wait;
  const now = host.now ?? (() => performance.now());
  const profile = browserProfileDirectory(host.home);
  const environment = serviceEnvironment(host.env);

  const command = async (words: readonly string[], timeoutMs: number) => {
    const result = await host
      .run(words, timeoutMs, environment)
      .catch(() => "timeout" as const);
    return result === "timeout" || result.exitCode !== 0 ? null : result.stdout;
  };

  /** The newest program of a build on disk, as the build's unit picks it. */
  const programOnDisk = async (build: BrowserBuild) => {
    if (build === "chrome") {
      const shown = await command([ordinaryChrome, "--version"], 30_000);
      const version = /^Google Chrome (\d+(?:\.\d+){3})\s/.exec(
        shown ?? "",
      )?.[1];
      return version === undefined ? null : { path: ordinaryChrome, version };
    }
    const browsers = join(host.home, ".agent-browser", "browsers");
    const versions = (await readdir(browsers).catch(() => []))
      .flatMap((name) => /^chrome-(\d+(?:\.\d+){3})$/.exec(name)?.[1] ?? [])
      .sort((a, b) => compareVersions(b, a));
    for (const version of versions)
      for (const place of ["chrome", "chrome-linux64/chrome"]) {
        const path = join(browsers, `chrome-${version}`, place);
        if (
          await access(path, constants.X_OK).then(
            () => true,
            () => false,
          )
        )
          return { path, version };
      }
    return null;
  };

  /** Whether a Chrome may open the profile: never one older than the Chrome
   * that opened it last, by the whole version. A profile no Chrome has opened
   * names none. */
  const opens = async (version: string) =>
    compareVersions(
      version,
      (
        await readFile(join(profile, "Last Version"), "utf8").catch(() => "")
      ).trim(),
    ) >= 0;

  const withBrowser = async <T>(
    use: (cdp: CdpConnection) => Promise<T>,
  ): Promise<T> => {
    const cdp = await host.connect();
    try {
      return await use(cdp);
    } finally {
      cdp.close();
    }
  };

  const runningVersion = () =>
    withBrowser(async (cdp) =>
      browserVersionOf((await cdp.send("Browser.getVersion")).product),
    ).catch(() => null);

  /** The pages people and agents have open, blank ones left out. */
  const openPages = () =>
    withBrowser(async (cdp) => {
      const { targetInfos } = await cdp.send("Target.getTargets");
      return (targetInfos as { type?: string; url?: string }[]).filter(
        (page) =>
          page.type === "page" &&
          !/^(?:|about:blank|chrome:\/\/newtab\/)$/.test(page.url ?? ""),
      ).length;
    }).catch(() => null);

  /** What names each lasting cookie, never its value, and only in this
   * process: the report has no more than a reason. Left out are those no
   * restart keeps, those that end within the hour and those the view removes
   * whenever it reaches the browser. */
  const lastingCookies = async (): Promise<ReadonlySet<string>> => {
    const isPublic = await host.isPublic();
    const soon = Date.now() / 1000 + 3600;
    return withBrowser(async (cdp) => {
      const { cookies } = await cdp.send("Storage.getCookies");
      return new Set(
        (cookies as (BrowserCookie & { expires?: number })[])
          .filter(
            (cookie) =>
              (cookie.expires ?? -1) > soon && !sweptCookie(cookie, isPublic),
          )
          .map(({ domain, path, name, partitionKey }) =>
            JSON.stringify([domain, path, name, partitionKey ?? null]),
          ),
      );
    });
  };

  /** Whether the browser keeps a page of the sign-in service from loading, in
   * a window of its own that closes at once. */
  const blocksAccountPages = (cdp: CdpConnection) =>
    (async () => {
      const { targetId } = await cdp.send("Target.createTarget", {
        url: "about:blank",
        newWindow: true,
        background: true,
      });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", {
          targetId,
          flatten: true,
        });
        const { errorText } = await cdp.send(
          "Page.navigate",
          { url: "https://auth.lazurio.ai/" },
          String(sessionId),
        );
        return errorText === "net::ERR_BLOCKED_BY_ADMINISTRATOR";
      } finally {
        await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
      }
    })();

  /** The build whose program the browser's unit runs now, null when it runs
   * neither. The unit's own text may name the other one: that of a change cut
   * off before systemd read it, with the browser started by hand since. */
  const runningBuild = async (): Promise<BrowserBuild | null> => {
    const pid = await browserMainPid(host.run, host.env);
    const program =
      pid === null
        ? ""
        : (await programOf(pid).catch(() => "")).replace(/ \(deleted\)$/, "");
    if (program === ordinaryChrome) return "chrome";
    return program.includes("/.agent-browser/browsers/chrome-")
      ? "testing"
      : null;
  };

  const currentBuild = async () =>
    (await runningBuild()) ?? (await environmentBrowserBuild(host.env));

  /** What does not hold in the running browser of `build`; with `version`,
   * also whether it is that one. */
  const unmet = async (
    build: BrowserBuild,
    version: string | null,
  ): Promise<string[]> => {
    const seen = await host.observe();
    if (seen.outcome !== "ok" && !aside.has(seen.reason ?? ""))
      return [seen.reason ?? "browser-not-answering"];
    if (
      (await runningBuild()) !== build ||
      (version !== null && (await runningVersion()) !== version)
    )
      return ["other-program"];
    const cards = await observePaymentCards({
      browser: { outcome: "ok" },
      extension: await environmentExtension(host.home, build),
      connect: host.connect,
      sleep,
    });
    if (cards.outcome !== "ok")
      return [String(cards.context?.cardCause ?? cards.reason)];
    return host.local === undefined ||
      (await withBrowser(blocksAccountPages).catch(() => false))
      ? []
      : ["pages-not-blocked"];
  };

  const holds = async (
    build: BrowserBuild,
    version: string | null,
    timeoutMs: number,
  ): Promise<string[]> => {
    const deadline = now() + timeoutMs;
    for (;;) {
      const reasons = await unmet(build, version).catch(() => [
        "browser-not-answering",
      ]);
      if (reasons.length === 0 || now() >= deadline) return reasons;
      await sleep(1_000);
    }
  };

  /** Starts a build that may run already, and returns what does not hold in
   * it. It gets a second start for that: a profile that came back from Chrome
   * for Testing has lost the packaged extension there, and the ordinary Chrome
   * then puts its installation off to the next start (measured on 159,
   * #978). */
  const start = async (
    build: BrowserBuild,
    version: string | null,
  ): Promise<string[]> => {
    if ((await host.converge(build)).state !== "enabled")
      return ["not-started"];
    const reasons = await holds(build, version, readyMs);
    if (reasons.length === 0) return reasons;
    host.progress("Starting it once more.");
    await command(["systemctl", "--user", "restart", browserUnit], stopMs);
    return holds(build, version, secondReadyMs);
  };

  /** What stands in the way of the change, before anything is touched. */
  const obstacles = async (
    from: BrowserBuild,
    to: BrowserBuild,
    running: string | null,
    next: Readonly<{ version: string }> | null,
  ): Promise<string[]> => {
    const back = await programOnDisk(from);
    const policy = await read(browserPolicyPathOf(to)).catch(() => null);
    // `du` fails over a file the running browser removed meanwhile and still
    // counts the rest.
    const used = Number.parseInt(
      (await command(
        ["/bin/sh", "-c", 'du -sk -- "$0" 2>/dev/null || :', profile],
        copyMs,
      )) ?? "",
      10,
    );
    const free = Number.parseInt(
      (
        (await command(
          ["df", "-k", "--output=avail", "--", browserDirectory(host.home)],
          30_000,
        )) ?? ""
      ).replace(/^\D+/, ""),
      10,
    );
    const local = join(profile, "Default");
    return [
      ...(running === null ? ["browser-not-running"] : []),
      ...(next === null
        ? [`${to}-missing`]
        : to === "chrome" && major(next.version) < firstOrdinaryMajor
          ? ["chrome-too-old"]
          : (await opens(next.version))
            ? []
            : ["older-than-profile"]),
      ...(back !== null && (await opens(back.version)) ? [] : ["no-way-back"]),
      ...(host.local === undefined ||
      browserPolicyGaps(policy, host.local.base).length === 0
        ? []
        : ["pages-policy"]),
      ...(to === "testing" ||
      holdsPackagedExtension(
        await read(packagedExtensionPolicyPath).catch(() => ""),
        host.home,
      )
        ? []
        : ["extension-policy"]),
      // One store in a SQLite file, one in a LevelDB folder. With both in a
      // profile the two builds read different ones (measured, #978).
      ...((await missing(join(local, "LocalStorage"))) ||
      (await missing(join(local, "Local Storage", "leveldb", "CURRENT")))
        ? []
        : ["two-storages"]),
      ...(free >= 2 * used + 1024 ** 2 ? [] : ["disk-space"]),
    ];
  };

  const stop = async () =>
    (await command(["systemctl", "--user", "stop", browserUnit], stopMs)) !==
    null;

  /** Closes the browser as a person would, waits until its last process has
   * written and ended, and only then stops the unit, before systemd starts
   * the browser again (`RestartSec=3`). */
  const close = async (): Promise<boolean> => {
    const pid = await browserMainPid(host.run, host.env);
    if (pid === null) return false;
    const tree = treeOf(await processes(), pid);
    await withBrowser((cdp) => cdp.send("Browser.close")).catch(() => {});
    const deadline = now() + closeMs;
    for (;;) {
      const running = await processes();
      if (![...tree].some((one) => running.has(one))) return stop();
      if (now() >= deadline) return false;
      await sleep(100);
    }
  };

  /** The whole profile next to itself, on disk and compared byte by byte. The
   * comparison also fails when something wrote into the profile meanwhile. */
  const copyProfile = async (to: BrowserBuild): Promise<boolean> => {
    const whole = profileCopyDirectory(host.home, to);
    const partial = unfinishedCopyDirectory(host.home, to);
    for (const path of [whole, partial])
      await rm(path, { recursive: true, force: true });
    for (const words of [
      ["cp", "-a", "--", profile, partial],
      ["sync", "-f", partial],
      [
        "/bin/sh",
        "-c",
        'exec diff -r --no-dereference -- "$0" "$1" >/dev/null 2>&1',
        profile,
        partial,
      ],
    ])
      if ((await command(words, copyMs)) === null) {
        await rm(partial, { recursive: true, force: true });
        return false;
      }
    await rename(partial, whole);
    await syncDirectory(dirname(whole));
    return true;
  };

  /** The earlier browser over the profile it left. */
  const bringBack = async (
    from: BrowserBuild,
    to: BrowserBuild,
  ): Promise<boolean> => {
    if (!(await stop())) return false;
    const failed = failedProfileDirectory(host.home);
    await rm(failed, { recursive: true, force: true });
    exchangePaths(profile, profileCopyDirectory(host.home, to));
    await rename(profileCopyDirectory(host.home, to), failed);
    // On disk before the unit is: a loss of power never leaves the earlier
    // unit with the changed profile.
    await syncDirectory(browserDirectory(host.home));
    const reasons = await start(from, null);
    await rm(failed, { recursive: true, force: true });
    return reasons.length === 0;
  };

  const report = async (
    outcome: BuildReport["outcome"],
    reasons: readonly string[] = [],
    known: Partial<BuildReport> = {},
  ): Promise<BuildReport> =>
    Object.freeze({
      build: await currentBuild(),
      version: await runningVersion(),
      target,
      targetVersion: null,
      pages: null,
      ...known,
      outcome,
      reasons,
    });

  if (target === null) return report("current");
  const lock = await lockBrowser(host.home, host.lockTimeoutMs ?? lockMs).catch(
    () => null,
  );
  if (lock === null) return report("refused", ["busy"]);
  try {
    const from = await currentBuild();
    const running = await runningVersion();
    const next = await programOnDisk(target);
    // Before any start of the same build too, a stopped one's included: the
    // program on disk may be older than the one that ran.
    if (from === target && next !== null && !(await opens(next.version)))
      return report("refused", ["older-than-profile"], {
        targetVersion: next.version,
      });
    const newer =
      running !== null &&
      next !== null &&
      compareVersions(next.version, running) > 0;
    if (from === target && !newer) {
      const reasons = confirm
        ? await start(target, null)
        : await holds(target, null, readyMs);
      return report(reasons.length === 0 ? "unchanged" : "failed", reasons);
    }
    const pages = running === null ? null : await openPages();
    const known = { targetVersion: next?.version ?? null, pages };
    const refused =
      from === target ? [] : await obstacles(from, target, running, next);
    if (refused.length > 0) return report("refused", refused, known);
    if (!confirm) return report("ready", [], known);

    /** The earlier browser again, over the profile that nothing changed. */
    const asBefore = async (reason: string) => {
      await host.converge(from);
      return report("returned", [reason], known);
    };
    const startNext = () => {
      host.progress(`Starting ${target} ${next?.version} and checking it.`);
      return start(target, next?.version ?? null);
    };
    host.progress("Closing the browser.");
    if (from === target) {
      if (!(await close())) return asBefore("not-closed");
      const reasons = await startNext();
      return report(
        reasons.length === 0 ? "updated" : "failed",
        reasons,
        known,
      );
    }
    let before: ReadonlySet<string>;
    try {
      before = await lastingCookies();
    } catch {
      return report("refused", ["browser-not-running"], known);
    }
    if (!(await close())) return asBefore("not-closed");
    host.progress("Copying the profile and comparing the copy.");
    if (!(await copyProfile(target).catch(() => false)))
      return asBefore("not-copied");
    let reasons = await startNext();
    if (reasons.length === 0) {
      await sleep(settleMs);
      const after = await lastingCookies().catch(() => new Set());
      if ([...before].some((cookie) => !after.has(cookie)))
        reasons = ["sign-ins-missing"];
    }
    if (reasons.length === 0) return report("changed", [], known);
    host.progress("A check does not hold; bringing the earlier browser back.");
    return (await bringBack(from, target).catch(() => false))
      ? report("returned", reasons, known)
      : report("failed", [...reasons, "not-brought-back"], known);
  } finally {
    await lock.release();
  }
}
