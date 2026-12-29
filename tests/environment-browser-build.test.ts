import { afterEach, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BuildHost, browserBuild } from "../src/browser/build";
import { runBrowserBuildCommand } from "../src/browser/build-cli";
import type { CdpConnection, CdpEvent } from "../src/browser/people/cdp";
import {
  packagedExtensionPolicy,
  packagedExtensionPolicyPath,
  writePackagedExtension,
} from "../src/browser/people/extension-package";
import {
  type BrowserBuild,
  browserProfileDirectory,
  lockBrowser,
  profileCopyDirectory,
} from "../src/browser/profile";
import {
  browserPolicyPath,
  browserUnit,
  environmentBrowserBuild,
  environmentExtension,
  ordinaryChrome,
  ordinaryChromePolicyPath,
  renderBrowserUnit,
} from "../src/browser/units";
import { runProcess } from "../src/update/self-check";

// `lazurio browser build` (F38's addendum of 2026-12-29): the Environment
// browser becomes the ordinary Chrome, or Chrome for Testing again, over the
// same profile. The profile, its copy and the comparison are real files here;
// systemd, Chrome and DevTools are played by `Environment` below.

const base = "vm-01.example.lazurio.io";
const local = { port: 4443, base };
const testing = "156.0.8078.73";
const chrome = "159.0.8154.112";
const pagesPolicy = JSON.stringify({
  URLBlocklist: [
    "lazurio.io",
    "auth.lazurio.ai",
    "dashboard.lazurio.ai",
    `launchpad.${base}`,
    `t3code.${base}`,
    `mausbot.${base}`,
    `browser.${base}`,
    `.${base}/oauth2`,
  ],
  URLAllowlist: [base],
});

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

const cookie = (name: string, more: Record<string, unknown> = {}) => ({
  name,
  value: `secret-${name}`,
  domain: ".mail.example",
  path: "/",
  expires: Date.now() / 1000 + 90 * 86_400,
  ...more,
});

type Options = Readonly<{
  runs?: BrowserBuild;
  /** The Chrome for Testing versions on disk. */
  onDisk?: readonly string[];
  /** The ordinary Chrome's version, null when it is not installed. */
  installed?: string | null;
  /** The browser that last opened the profile. */
  last?: string;
  /** The version that runs, when another one came on disk since its start. */
  running?: string;
  /** The browser does not run. */
  stopped?: boolean;
  policies?: Readonly<Record<string, string>>;
  files?: Readonly<Record<string, string>>;
  /** Free kilobytes on the disk. */
  free?: number;
  /** A command, by a part of it, that fails. */
  fails?: string;
  /** The browser never ends. */
  hangs?: boolean;
  /** Something writes into the profile while it is copied. */
  writes?: boolean;
  /** The command is killed once, when it has written a build's unit and not
   * started it. */
  killed?: boolean;
  /** What a started build does not do, by build. */
  broken?: Partial<
    Record<
      BrowserBuild,
      "start" | "extension" | "extension-once" | "pages" | "cookies" | "unit"
    >
  >;
}>;

/** An Environment whose browser runs `runs` over a profile with sign-ins. */
async function environment(options: Options = {}) {
  root = await realpath(await mkdtemp(join(tmpdir(), "browser-build-")));
  const home = root;
  const env = { HOME: home, XDG_RUNTIME_DIR: "/run/user/1000" };
  const units = join(home, ".config", "systemd", "user");
  const profile = browserProfileDirectory(home);
  const last =
    options.last ??
    options.running ??
    (options.runs === "chrome" ? chrome : testing);
  const files: Record<string, string> = {
    "Last Version": last,
    "Local State": "{}",
    "Default/Cookies": "sign-ins",
    "Default/LocalStorage": "sessions",
    ...options.files,
  };
  for (const [file, text] of Object.entries(files)) {
    await mkdir(join(profile, file, ".."), { recursive: true });
    await writeFile(join(profile, file), text);
  }
  await symlink("/nowhere", join(profile, "SingletonLink"));
  for (const version of options.onDisk ?? [testing]) {
    const directory = join(
      home,
      ".agent-browser/browsers",
      `chrome-${version}`,
    );
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "chrome"), "");
    await chmod(join(directory, "chrome"), 0o755);
  }
  await mkdir(units, { recursive: true });
  await writeFile(
    join(units, browserUnit),
    renderBrowserUnit(local, options.runs ?? "testing"),
  );
  const policies: Record<string, string> = options.policies ?? {
    [browserPolicyPath]: pagesPolicy,
    [ordinaryChromePolicyPath]: pagesPolicy,
    [packagedExtensionPolicyPath]: JSON.stringify(
      packagedExtensionPolicy(home),
    ),
  };
  const installed =
    options.installed === undefined ? chrome : options.installed;
  const newest = [...(options.onDisk ?? [testing])].sort().at(-1) ?? testing;
  const versionOf = (build: BrowserBuild) =>
    build === "chrome" ? (installed ?? "") : newest;
  const parts = (version: string) => version.split(".").map(Number);
  const older = (version: string, than: string) => {
    const other = parts(than);
    const at = parts(version).findIndex((part, i) => part !== other[i]);
    return at >= 0 && (parts(version)[at] ?? 0) < (other[at] ?? 0);
  };

  /** What happened, in order. */
  const events: string[] = [];
  let running: BrowserBuild | null =
    options.stopped === true ? null : (options.runs ?? "testing");
  let version = options.running ?? versionOf(options.runs ?? "testing");
  let clock = 0;
  let starts = 0;
  let killed = options.killed !== true;
  const profileFiles = async (directory = profile) => {
    const found: Record<string, string> = {};
    for (const file of Object.keys(files))
      found[file] = await readFile(join(directory, file), "utf8").catch(
        () => "gone",
      );
    return found;
  };
  /** Whatever stops the command here, the next start is safe: the profile is
   * whole, and the build the unit names is no older than the one that last
   * opened it. */
  const safe = async (where: string) => {
    const now = await profileFiles();
    const build = await environmentBrowserBuild(env);
    if (
      Object.values(now).includes("gone") ||
      older(versionOf(build), now["Last Version"] ?? "")
    )
      throw new Error(
        `not safe before ${where}: ${build} over ${JSON.stringify(now)}`,
      );
  };
  const start = async (build: BrowserBuild) => {
    starts++;
    if (options.broken?.[build] === "start") return;
    running = build;
    version = versionOf(build);
    // A browser changes the profile it opens.
    await writeFile(join(profile, "Last Version"), versionOf(build));
    await writeFile(
      join(profile, "Local State"),
      `opened by ${versionOf(build)}`,
    );
  };

  const connect = async (): Promise<CdpConnection> => {
    if (running === null) throw new Error("refused");
    const build = running;
    const broken = options.broken?.[build];
    const listeners: ((event: CdpEvent) => void)[] = [];
    return {
      send: async (method, params = {}) => {
        if (running === null) throw new Error("closed");
        switch (method) {
          case "Browser.getVersion":
            return { product: `Chrome/${version}` };
          case "Browser.close":
            events.push("close");
            if (options.hangs !== true) running = null;
            return {};
          case "Target.getTargets":
            return {
              targetInfos: [
                { targetId: "BLANK", type: "page", url: "about:blank" },
                {
                  targetId: "MAIL",
                  type: "page",
                  url: "https://mail.example/",
                },
                {
                  targetId: "UI",
                  type: "browser_ui",
                  url: "chrome://omnibox/",
                },
              ],
            };
          case "Storage.getCookies":
            events.push("cookies");
            return {
              cookies: [
                cookie("session", { expires: -1 }),
                cookie("ends-soon", { expires: Date.now() / 1000 + 60 }),
                // The view removes a Lazurio session whenever it connects.
                cookie("_lazurio", { domain: `.${base}` }),
                ...(broken === "cookies" ? [] : [cookie("kept")]),
              ],
            };
          case "ServiceWorker.enable": {
            const { id } = await environmentExtension(home, build);
            const missing =
              broken === "extension" ||
              (broken === "extension-once" && starts < 2);
            for (const listener of missing ? [] : listeners)
              listener({
                method: "ServiceWorker.workerVersionUpdated",
                params: {
                  versions: [
                    {
                      versionId: "1",
                      scriptURL: `chrome-extension://${id}/background.js`,
                      status: "activated",
                      runningStatus: "running",
                      targetId: "WORKER",
                    },
                  ],
                },
              });
            return {};
          }
          case "Runtime.evaluate":
            return {
              result: {
                value: {
                  value: false,
                  levelOfControl: "controlled_by_this_extension",
                  version: (await environmentExtension(home, build)).version,
                },
              },
            };
          case "Page.navigate":
            events.push(`navigate ${params.url}`);
            return broken === "pages"
              ? { frameId: "F" }
              : { errorText: "net::ERR_BLOCKED_BY_ADMINISTRATOR" };
          case "Target.attachToTarget":
            return { sessionId: "S" };
          case "Target.createTarget":
            return { targetId: "NEW" };
          default:
            return {};
        }
      },
      onEvent: (listener) => {
        listeners.push(listener);
      },
      onClose: () => {},
      close: () => {},
    };
  };

  const progress: string[] = [];
  const host: BuildHost = {
    home,
    env,
    local,
    connect,
    isPublic: async () => false,
    progress: (line) => progress.push(line),
    read: async (path) => {
      const text = policies[path];
      if (text === undefined) throw new Error("ENOENT");
      return text;
    },
    // The browser's main process and one helper of it.
    processes: async () =>
      new Map([
        [1, 0],
        ...(running === null
          ? []
          : ([
              [4242, 1],
              [4243, 4242],
            ] as const)),
      ]),
    programOf: async () =>
      running === "chrome"
        ? ordinaryChrome
        : `${home}/.agent-browser/browsers/chrome-${newest}/chrome (deleted)`,
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    observe: async () =>
      running === null
        ? { outcome: "warn", reason: "browser-unit-failed" }
        : options.broken?.[running] === "unit"
          ? { outcome: "warn", reason: "browser-outside-unit" }
          : // Says nothing about the build.
            { outcome: "warn", reason: "browser-profile-copy-left" },
    run: async (words, timeoutMs, environment) => {
      const text = words.join(" ");
      if (words[0] === "systemctl") {
        if (words.includes("show"))
          return { exitCode: 0, stdout: running === null ? "0\n" : "4242\n" };
        await safe(text);
        events.push(words.slice(2).join(" "));
        if (words[2] === "stop") running = null;
        if (words[2] === "restart")
          await start(await environmentBrowserBuild(env));
        return { exitCode: 0, stdout: "" };
      }
      if (words[0] === ordinaryChrome)
        return installed === null
          ? { exitCode: 127, stdout: "" }
          : { exitCode: 0, stdout: `Google Chrome ${installed} \n` };
      if (words[0] === "df")
        return { exitCode: 0, stdout: `Avail\n${options.free ?? 10 ** 9}\n` };
      if (/^(cp|sync)$/.test(words[0] ?? "") || text.includes("diff")) {
        await safe(text);
        if (running !== null) throw new Error("the browser still runs");
        events.push(text.includes("diff") ? "diff" : (words[0] as string));
        if (options.fails !== undefined && text.includes(options.fails))
          return { exitCode: 1, stdout: "" };
        if (options.writes === true && text.includes("diff"))
          await writeFile(join(profile, "Default/Cookies"), "changed");
      }
      return runProcess(words, timeoutMs, environment);
    },
    converge: async (build) => {
      await safe(`the units of ${build}`);
      events.push(`units ${build}`);
      if (build === "chrome") await writePackagedExtension(home);
      const same = (await environmentBrowserBuild(env)) === build;
      await writeFile(
        join(units, browserUnit),
        renderBrowserUnit(local, build),
      );
      if (!killed) {
        killed = true;
        throw new Error("killed");
      }
      await safe(`the start of ${build}`);
      // The start of a unit that runs, with the same text, changes nothing.
      if (running === null || !same) await start(build);
      return { state: "enabled" };
    },
  };
  return {
    home,
    host,
    events,
    progress,
    profile,
    profileFiles,
    env,
    waited: () => clock,
    start,
    left: async () =>
      (await readdir(join(profile, "..")))
        .filter((name) => name.startsWith("profile"))
        .sort(),
  };
}

test("without a build it says what runs; without --confirm it says what a change needs, and touches nothing", async () => {
  const world = await environment();
  expect(await browserBuild(null, false, world.host)).toEqual({
    build: "testing",
    version: testing,
    target: null,
    targetVersion: null,
    outcome: "current",
    reasons: [],
    pages: null,
  });
  const before = await world.profileFiles();
  expect(await browserBuild("chrome", false, world.host)).toEqual({
    build: "testing",
    version: testing,
    target: "chrome",
    targetVersion: chrome,
    outcome: "ready",
    reasons: [],
    pages: 1,
  });
  expect(world.events).toEqual([]);
  expect(await world.profileFiles()).toEqual(before);
  expect(await world.left()).toEqual(["profile"]);
});

test("the browser closes, its whole profile is copied, the ordinary Chrome opens it and every check holds", async () => {
  const world = await environment();
  const before = await world.profileFiles();
  expect(await browserBuild("chrome", true, world.host)).toEqual({
    build: "chrome",
    version: chrome,
    target: "chrome",
    targetVersion: chrome,
    outcome: "changed",
    reasons: [],
    pages: 1,
  });
  expect(world.events).toEqual([
    "cookies",
    "close",
    // Its last process ended; systemd must not start it again meanwhile.
    `stop ${browserUnit}`,
    "cp",
    "sync",
    "diff",
    "units chrome",
    "navigate https://auth.lazurio.ai/",
    "cookies",
  ]);
  // The copy is the profile as the earlier browser left it, links included.
  const copy = profileCopyDirectory(world.home, "chrome");
  expect(await world.profileFiles(copy)).toEqual(before);
  expect(await readdir(copy)).toContain("SingletonLink");
  expect(await world.left()).toEqual(["profile", "profile-before-chrome"]);
  expect((await world.profileFiles())["Default/Cookies"]).toBe("sign-ins");
  // Chrome looks at its Google accounts after its start: the sign-ins count
  // again later.
  expect(world.waited()).toBeGreaterThanOrEqual(15_000);
  // No value of a cookie, and no name, leaves the process.
  expect(JSON.stringify(world.progress)).not.toMatch(/secret|kept/);

  // Again: the same build keeps running and is only checked.
  for (const confirm of [false, true]) {
    world.events.length = 0;
    expect(await browserBuild("chrome", confirm, world.host)).toMatchObject({
      outcome: "unchanged",
      build: "chrome",
    });
    expect(world.events).toEqual([
      ...(confirm ? ["units chrome"] : []),
      "navigate https://auth.lazurio.ai/",
    ]);
  }
});

test("a newer version on disk starts with --confirm: no other build, no copy, the same checks", async () => {
  const newer = "160.0.8201.44";
  for (const [runs, options] of [
    ["chrome", { installed: newer, running: chrome }],
    ["testing", { onDisk: [testing, newer], running: testing }],
  ] as const) {
    const world = await environment({ runs, ...options });
    const report = {
      build: runs,
      target: runs,
      targetVersion: newer,
      reasons: [],
      pages: 1,
    };
    expect(await browserBuild(runs, false, world.host)).toEqual({
      ...report,
      version: options.running,
      outcome: "ready",
    });
    expect(world.events).toEqual([]);
    expect(await browserBuild(runs, true, world.host)).toEqual({
      ...report,
      version: newer,
      outcome: "updated",
    });
    expect(world.events).toEqual([
      "close",
      `stop ${browserUnit}`,
      `units ${runs}`,
      "navigate https://auth.lazurio.ai/",
    ]);
    expect(await world.left()).toEqual(["profile"]);
    expect(await browserBuild(runs, true, world.host)).toMatchObject({
      outcome: "unchanged",
      version: newer,
    });
    await rm(world.home, { recursive: true, force: true });
  }
});

test("a newer version that does not close the earlier one or fails its checks says so", async () => {
  const waiting = {
    runs: "chrome",
    installed: "160.0.8201.44",
    running: chrome,
  } as const;
  const hanging = await environment({ ...waiting, hangs: true });
  expect(await browserBuild("chrome", true, hanging.host)).toMatchObject({
    outcome: "returned",
    reasons: ["not-closed"],
    version: chrome,
  });
  expect(hanging.events).toEqual(["close", "units chrome"]);
  await rm(hanging.home, { recursive: true, force: true });
  // The earlier program is gone from the disk: there is nothing to go back to.
  const broken = await environment({
    ...waiting,
    broken: { chrome: "extension" },
  });
  expect(await browserBuild("chrome", true, broken.host)).toMatchObject({
    outcome: "failed",
    reasons: ["extension-not-running"],
    version: "160.0.8201.44",
  });
  expect(await broken.left()).toEqual(["profile"]);
});

test("a program on disk that is older than the one that last opened the profile is never started, whether the browser runs, is stopped or does not hold a check", async () => {
  // The same major version counts too, and its last number as a number.
  for (const [runs, last, options] of [
    ["chrome", "159.0.8154.112", { installed: "159.0.8154.50" }],
    ["testing", "159.0.8154.112", { onDisk: ["159.0.8154.50"] }],
    ["testing", chrome, { onDisk: [testing] }],
  ] as const)
    for (const state of [
      { stopped: true },
      {},
      { broken: { [runs]: "extension" } },
    ] as const)
      for (const confirm of [false, true]) {
        const world = await environment({
          runs,
          running: last,
          ...options,
          ...state,
        });
        const before = await world.profileFiles();
        expect(await browserBuild(runs, confirm, world.host)).toEqual({
          build: runs,
          version: "stopped" in state ? null : last,
          target: runs,
          targetVersion:
            "installed" in options ? options.installed : options.onDisk[0],
          outcome: "refused",
          reasons: ["older-than-profile"],
          pages: null,
        });
        expect(world.events).toEqual([]);
        expect(await world.profileFiles()).toEqual(before);
        await rm(world.home, { recursive: true, force: true });
      }
});

test("a stopped browser starts again when the program on disk may open its profile", async () => {
  for (const installed of ["159.0.8154.112", "159.0.8154.120", "160.0.1.1"]) {
    const world = await environment({
      runs: "chrome",
      last: "159.0.8154.112",
      installed,
      stopped: true,
    });
    expect(await browserBuild("chrome", true, world.host)).toMatchObject({
      outcome: "unchanged",
      build: "chrome",
      version: installed,
    });
    await rm(world.home, { recursive: true, force: true });
  }
});

test("a change that was cut off ends with the same command", async () => {
  const world = await environment({ killed: true });
  await expect(browserBuild("chrome", true, world.host)).rejects.toThrow(
    "killed",
  );
  expect(await world.left()).toEqual(["profile", "profile-before-chrome"]);
  // The unit names the ordinary Chrome and nothing runs.
  expect(await browserBuild("chrome", false, world.host)).toMatchObject({
    outcome: "failed",
    reasons: ["browser-unit-failed"],
    build: "chrome",
    version: null,
  });
  expect(await browserBuild("chrome", true, world.host)).toMatchObject({
    outcome: "unchanged",
    build: "chrome",
    version: chrome,
  });
});

test("a cut-off change whose earlier browser was started by hand is done again whole", async () => {
  // systemd has not read the unit that names the ordinary Chrome.
  const world = await environment({ killed: true });
  await expect(browserBuild("chrome", true, world.host)).rejects.toThrow(
    "killed",
  );
  await world.start("testing");
  await writeFile(join(world.profile, "Default/Cookies"), "newer sign-ins");
  expect(await browserBuild("chrome", false, world.host)).toMatchObject({
    outcome: "ready",
    build: "testing",
    version: testing,
  });
  expect(await browserBuild("chrome", true, world.host)).toMatchObject({
    outcome: "changed",
    build: "chrome",
    version: chrome,
  });
  // The copy is of what the earlier browser left now.
  expect(
    (await world.profileFiles(profileCopyDirectory(world.home, "chrome")))[
      "Default/Cookies"
    ],
  ).toBe("newer sign-ins");
});

test("a running build with a check that does not hold starts again only with --confirm", async () => {
  const world = await environment({
    runs: "chrome",
    broken: { chrome: "extension-once" },
  });
  expect(await browserBuild("chrome", false, world.host)).toMatchObject({
    outcome: "failed",
    reasons: ["extension-not-running"],
  });
  expect(world.events).toEqual([]);
  // The first start of this world is still to come, then the one that helps.
  await world.start("chrome");
  expect(await browserBuild("chrome", true, world.host)).toMatchObject({
    outcome: "unchanged",
    reasons: [],
  });
  expect(world.events.filter((event) => event.startsWith("restart"))).toEqual([
    `restart ${browserUnit}`,
  ]);
});

test("what stands in the way is said before anything is touched", async () => {
  const policies = (home: string, without?: string) =>
    Object.fromEntries(
      Object.entries({
        [browserPolicyPath]: pagesPolicy,
        [ordinaryChromePolicyPath]: pagesPolicy,
        [packagedExtensionPolicyPath]: JSON.stringify(
          packagedExtensionPolicy(home),
        ),
      }).filter(([path]) => path !== without),
    );
  const refused = async (options: Options, target: BrowserBuild = "chrome") => {
    const world = await environment(options);
    const report = await browserBuild(target, true, world.host);
    expect(report.outcome).toBe("refused");
    expect(world.events).toEqual([]);
    expect(await world.left()).toEqual(["profile"]);
    await rm(world.home, { recursive: true, force: true });
    return report.reasons;
  };
  expect(await refused({ installed: null })).toEqual(["chrome-missing"]);
  // The ordinary 158 does not read what Chrome for Testing stored.
  expect(await refused({ installed: "158.0.8127.36" })).toEqual([
    "chrome-too-old",
  ]);
  // An older Chrome over a newer one's profile deletes data and signs the
  // Google accounts out.
  expect(await refused({ last: "160.0.1.1", onDisk: ["160.0.1.1"] })).toEqual([
    "older-than-profile",
  ]);
  expect(await refused({ runs: "chrome" }, "testing")).toEqual([
    "older-than-profile",
  ]);
  // The whole version counts, and its last number as a number.
  expect(
    await refused({
      last: "159.0.8154.112",
      onDisk: ["159.0.8154.112"],
      installed: "159.0.8154.50",
    }),
  ).toEqual(["older-than-profile"]);
  expect(await refused({ runs: "chrome", onDisk: [] }, "testing")).toEqual([
    "testing-missing",
  ]);
  // The earlier build must be able to open the profile again.
  expect(await refused({ onDisk: [] })).toEqual(["no-way-back"]);
  expect(await refused({ last: chrome })).toEqual(["no-way-back"]);
  expect(
    await refused({
      last: "159.0.8154.112",
      onDisk: ["159.0.8154.50"],
      installed: "159.0.8154.112",
    }),
  ).toEqual(["no-way-back"]);
  // Machines' two policies.
  const home = "/home/other";
  expect(await refused({ policies: policies(home) })).toEqual([
    "extension-policy",
  ]);
  expect(await refused({ policies: {} })).toEqual([
    "pages-policy",
    "extension-policy",
  ]);
  // Chrome for Testing takes the unpacked extension: no policy for it.
  expect(
    await refused(
      { runs: "chrome", onDisk: [chrome], policies: {} },
      "testing",
    ),
  ).toEqual(["pages-policy"]);
  // localStorage in both forms: each build would read another one.
  expect(
    await refused({
      files: { "Default/Local Storage/leveldb/CURRENT": "MANIFEST" },
    }),
  ).toEqual(["two-storages"]);
  expect(await refused({ free: 1024 })).toEqual(["disk-space"]);
});

test("a browser that does not close, and a copy that fails or differs, leave everything as it was", async () => {
  for (const [options, reason, events] of [
    [{ hangs: true }, "not-closed", ["cookies", "close", "units testing"]],
    [
      { fails: "cp" },
      "not-copied",
      ["cookies", "close", `stop ${browserUnit}`, "cp", "units testing"],
    ],
    [
      { fails: "sync" },
      "not-copied",
      [
        "cookies",
        "close",
        `stop ${browserUnit}`,
        "cp",
        "sync",
        "units testing",
      ],
    ],
    [
      { writes: true },
      "not-copied",
      [
        "cookies",
        "close",
        `stop ${browserUnit}`,
        "cp",
        "sync",
        "diff",
        "units testing",
      ],
    ],
  ] as const) {
    const world = await environment(options);
    expect(await browserBuild("chrome", true, world.host)).toMatchObject({
      outcome: "returned",
      reasons: [reason],
      build: "testing",
      version: testing,
    });
    expect(world.events).toEqual([...events]);
    expect(await world.left()).toEqual(["profile"]);
    await rm(world.home, { recursive: true, force: true });
  }
});

test("a build whose checks do not hold starts once more, and then the earlier profile and browser come back", async () => {
  for (const [broken, reason] of [
    ["start", "browser-unit-failed"],
    ["extension", "extension-not-running"],
    ["pages", "pages-not-blocked"],
    ["unit", "browser-outside-unit"],
  ] as const) {
    const world = await environment({ broken: { chrome: broken } });
    const before = await world.profileFiles();
    expect(await browserBuild("chrome", true, world.host)).toMatchObject({
      outcome: "returned",
      reasons: [reason],
      build: "testing",
      version: testing,
    });
    expect(
      world.events.filter((event) => !event.startsWith("navigate")),
    ).toEqual([
      "cookies",
      "close",
      `stop ${browserUnit}`,
      "cp",
      "sync",
      "diff",
      "units chrome",
      `restart ${browserUnit}`,
      `stop ${browserUnit}`,
      "units testing",
    ]);
    // The profile from before, not the one the other build opened, which goes.
    expect(await world.left()).toEqual(["profile"]);
    expect(await world.profileFiles()).toEqual({
      ...before,
      "Local State": `opened by ${testing}`,
    });
    await rm(world.home, { recursive: true, force: true });
  }
});

test("an extension that comes only with the second start is enough", async () => {
  // A profile that was in Chrome for Testing meanwhile: the ordinary Chrome
  // puts the extension's installation off to its next start.
  const world = await environment({ broken: { chrome: "extension-once" } });
  expect(await browserBuild("chrome", true, world.host)).toMatchObject({
    outcome: "changed",
    reasons: [],
  });
  expect(world.events.filter((event) => event.startsWith("restart"))).toEqual([
    `restart ${browserUnit}`,
  ]);
});

test("lasting sign-ins that are gone after the start bring the earlier browser back", async () => {
  const world = await environment({ broken: { chrome: "cookies" } });
  expect(await browserBuild("chrome", true, world.host)).toMatchObject({
    outcome: "returned",
    reasons: ["sign-ins-missing"],
    build: "testing",
  });
  expect((await world.profileFiles())["Last Version"]).toBe(testing);
});

test("Chrome for Testing of the same version comes back over the profile the ordinary Chrome used", async () => {
  const world = await environment({
    runs: "chrome",
    onDisk: [testing, chrome],
  });
  expect(await browserBuild("testing", true, world.host)).toMatchObject({
    outcome: "changed",
    build: "testing",
    version: chrome,
  });
  expect(await world.left()).toEqual(["profile", "profile-before-testing"]);
});

test("a return that does not come to a whole browser says so and keeps what there is", async () => {
  const world = await environment({
    broken: { chrome: "start", testing: "start" },
  });
  expect(await browserBuild("chrome", true, world.host)).toMatchObject({
    outcome: "failed",
    reasons: ["browser-unit-failed", "not-brought-back"],
    build: "testing",
    version: null,
  });
  expect((await world.profileFiles())["Default/Cookies"]).toBe("sign-ins");
});

test("one command at a time works with the browser", async () => {
  const world = await environment();
  const lock = await lockBrowser(world.home, 0);
  const host = { ...world.host, lockTimeoutMs: 0 };
  expect(await browserBuild("chrome", true, host)).toMatchObject({
    outcome: "refused",
    reasons: ["busy"],
    build: "testing",
  });
  expect(world.events).toEqual([]);
  await lock.release();
  expect(await browserBuild("chrome", true, host)).toMatchObject({
    outcome: "changed",
  });
});

const command = async (args: string[], host: BuildHost | null) => {
  const lines: string[] = [];
  const answer = await runBrowserBuildCommand(args, {
    env: {},
    platform: "linux",
    progress: (line: string) => lines.push(line),
    host:
      host === null
        ? null
        : { ...host, progress: (line: string) => lines.push(line) },
  } as unknown as Parameters<typeof runBrowserBuildCommand>[1]);
  return { ...answer, lines };
};

test("lazurio browser build: its words and exit status", async () => {
  for (const args of [
    ["edge"],
    ["chrome", "testing"],
    ["--confirm"],
    ["chrome", "--force"],
  ])
    expect(await command(args, null)).toMatchObject({
      code: 2,
      stderr: "Usage: browser build [chrome|testing] [--confirm] [--json]",
    });
  expect(await command(["chrome"], null)).toMatchObject({ code: 10 });

  const world = await environment();
  expect(await command([], world.host)).toMatchObject({
    code: 0,
    stdout: `The Environment browser is Chrome for Testing ${testing}.`,
  });
  const ready = await command(["chrome"], world.host);
  expect(ready.code).toBe(3);
  expect(ready.stdout).toContain("The change closes 1 open page.");
  expect(ready.stdout).toContain("lazurio browser build chrome --confirm");
  expect(ready.lines).toEqual([]);
  const changed = await command(["chrome", "--confirm", "--json"], world.host);
  expect(changed.code).toBe(0);
  expect(changed.stderr).toBeUndefined();
  expect(JSON.parse(changed.stdout ?? "")).toEqual({
    schema: "lazurio.browser-build.v1",
    build: "chrome",
    version: chrome,
    target: "chrome",
    targetVersion: chrome,
    outcome: "changed",
    reasons: [],
    pages: 1,
  });
  expect(changed.lines).toEqual([
    "Closing the browser.",
    "Copying the profile and comparing the copy.",
    `Starting chrome ${chrome} and checking it.`,
  ]);
  const refused = await command(["testing"], world.host);
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("Nothing was changed:");
  expect(refused.stderr).toContain("sign the Google accounts out");
});

test("the start of a newer version has words of its own", async () => {
  const world = await environment({
    runs: "chrome",
    installed: "160.0.8201.44",
    running: chrome,
  });
  const ready = await command(["chrome"], world.host);
  expect(ready.code).toBe(3);
  expect(ready.stdout).toContain(
    "Everything is ready for the ordinary Chrome 160.0.8201.44.",
  );
  expect(await command(["chrome", "--confirm"], world.host)).toMatchObject({
    code: 0,
    stdout:
      "The Environment browser is the ordinary Chrome 160.0.8201.44. The start of the newer version closed 1 open page.",
    lines: [
      "Closing the browser.",
      "Starting chrome 160.0.8201.44 and checking it.",
    ],
  });
});

test("every reason has words of its own", async () => {
  const world = await environment({ broken: { chrome: "cookies" } });
  const returned = await command(["chrome", "--confirm"], world.host);
  expect(returned.code).toBe(1);
  expect(returned.stderr).toContain(
    "It was not changed to the ordinary Chrome",
  );
  expect(returned.stderr).toContain("cookies that keep people signed in");
  await rm(world.home, { recursive: true, force: true });
  const failed = await environment({
    broken: { chrome: "start", testing: "start" },
  });
  expect(
    (await command(["chrome", "--confirm"], failed.host)).stderr,
  ).toContain("docs/environment-browser.md");
});
