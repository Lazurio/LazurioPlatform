import { afterEach, expect, test } from "bun:test";
import { createHash, createPublicKey, verify } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { crc32 } from "node:zlib";
import {
  browserExtensionDirectory,
  browserExtensionFiles,
  browserExtensionIdOf,
} from "../src/browser/people/extension";
import {
  holdsPackagedExtension,
  packagedExtensionDigest,
  packagedExtensionDirectory,
  packagedExtensionId,
  packagedExtensionPolicy,
  packagedExtensionPolicyPath,
  packagedExtensionVersion,
  writePackagedExtension,
  writtenPackageVersion,
} from "../src/browser/people/extension-package";
import {
  browserProfileDirectory,
  failedProfileDirectory,
  lockBrowser,
  profileCopies,
  profileCopyDays,
  profileCopyDirectory,
  removeOldProfileCopies,
  unfinishedCopyDirectory,
} from "../src/browser/profile";
import {
  browserBuildOf,
  browserFlags,
  browserPolicyPath,
  browserResolverRule,
  browserUnit,
  environmentBrowserBuild,
  environmentExtension,
  installEnvironmentBrowser,
  observeEnvironmentBrowser,
  ordinaryChrome,
  ordinaryChromePolicyPath,
  renderBrowserUnit,
} from "../src/browser/units";
import type { ProcessRunner } from "../src/update/self-check";
import { unitMarker } from "../src/update/service-control";

// The Environment browser as the ordinary Chrome of Google's Ubuntu package
// (F38's addendum of 2026-12-29): its unit, the packaged extension, what
// install and update leave as it is, and what doctor says about its age. The
// change itself is in environment-browser-build.test.ts. No real systemd or
// browser here.

const origin = "https://browser.workspace.example.lazurio.io";
const entry = Object.freeze({ origin, listenPort: 4848 });
const selector = "/home/operator/.local/share/lazurio/bin/lazurio";
const day = 86_400_000;

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});
/** A home with the browser's units where the installer looks for them. */
async function temporaryHome() {
  root = await realpath(await mkdtemp(join(tmpdir(), "browser-ordinary-")));
  const env = { HOME: root, XDG_RUNTIME_DIR: "/run/user/1000" };
  const directory = join(root, ".config", "systemd", "user");
  await mkdir(directory, { recursive: true });
  return { home: root, env, directory };
}

const lineOf = (unit: string, start: string) =>
  unit.split("\n").find((line) => line.startsWith(start)) ?? "";

test("the ordinary Chrome's unit differs from Chrome for Testing's only where the build does", () => {
  const local = { port: 4443, base: "vm-01.example.lazurio.io" };
  const testing = renderBrowserUnit(local).split("\n");
  const chrome = renderBrowserUnit(local, "chrome").split("\n");
  expect(chrome.filter((line) => !testing.includes(line))).toEqual([
    chrome[0] as string,
    "Environment=CHROME_VERSION_EXTRA=stable",
    `Environment=LAZURIO_BROWSER_EXTENSION=${packagedExtensionDigest}`,
    lineOf(chrome.join("\n"), "ExecStart="),
    lineOf(chrome.join("\n"), "ExecStop="),
  ]);
  const start = lineOf(chrome.join("\n"), "ExecStart=");
  expect(start).toStartWith(
    `ExecStart=/bin/sh -c 'b=${ordinaryChrome}; [ -x "$$b" ] || exit 78; exec "$$b" --user-data-dir=%h/.local/share/lazurio-browser/profile --remote-debugging-port=9222 `,
  );
  expect(start).toContain(
    `--host-resolver-rules=${browserResolverRule(local)}`,
  );
  // The same flags but the two that load an unpacked extension, which this
  // build ignores: a managed policy installs the packed one.
  for (const flag of browserFlags)
    expect(start.includes(flag)).toBe(
      !flag.startsWith("--load-extension=") &&
        !flag.startsWith("--disable-features="),
    );
});

test("the unit's first line says which build runs, and an earlier Lazurio takes the ordinary Chrome's for someone else's", async () => {
  const { env, directory } = await temporaryHome();
  expect(browserBuildOf(renderBrowserUnit())).toBe("testing");
  const chrome = renderBrowserUnit(undefined, "chrome");
  expect(browserBuildOf(chrome)).toBe("chrome");
  expect(browserBuildOf("[Unit]\nDescription=mine\n")).toBeNull();
  // Before this build the installer rewrote what starts with `unitMarker`. It
  // must not put an older Chrome for Testing over this profile.
  expect(chrome.startsWith(unitMarker)).toBe(false);
  // Without a unit, and with someone else's, the browser is as it always was.
  expect(await environmentBrowserBuild(env)).toBe("testing");
  await writeFile(join(directory, browserUnit), chrome);
  expect(await environmentBrowserBuild(env)).toBe("chrome");
});

test("the ordinary Chrome is asked to end alone, and its stop waits for its other processes, not for ever", async () => {
  const { home } = await temporaryHome();
  const stop = lineOf(renderBrowserUnit(undefined, "chrome"), "ExecStop=")
    .replace(/^ExecStop=-\/bin\/sh -c '(.*)'$/, "$1")
    .replaceAll("$$", "$");
  // A process named as Chrome's are, and a group that lists it.
  const chrome = join(home, "chrome_worker");
  await symlink("/bin/sleep", chrome);
  const group = join(home, "cgroup.procs");
  const run = async (seconds: string, rounds: string) => {
    const main = Bun.spawn(["/bin/sleep", "30"]);
    const worker = Bun.spawn([chrome, seconds]);
    await writeFile(group, `${worker.pid}\n`);
    const script = stop
      .replace(
        "g=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)/cgroup.procs",
        `g=${group}`,
      )
      .replace("-lt 80", `-lt ${rounds}`);
    expect(script).not.toBe(stop);
    const from = performance.now();
    const shell = Bun.spawn(["/bin/sh", "-c", script], {
      env: { PATH: process.env.PATH ?? "", MAINPID: String(main.pid) },
      stderr: "pipe",
    });
    expect(await shell.exited).toBe(0);
    expect(await new Response(shell.stderr).text()).toBe("");
    const took = performance.now() - from;
    await main.exited;
    expect(main.signalCode).toBe("SIGTERM");
    // Only the main process is signalled.
    const alive = worker.exitCode === null && worker.signalCode === null;
    worker.kill();
    await worker.exited;
    return { took, alive };
  };
  const waited = await run("0.6", "80");
  expect(waited.took).toBeGreaterThan(450);
  expect(waited.took).toBeLessThan(5_000);
  expect((await run("30", "3")).alive).toBe(true);
});

/** Reads a CRX3 file: its key, the proof over its content, its id and the
 * archive's files. */
function readPackage(bytes: Buffer) {
  expect(bytes.subarray(0, 4).toString()).toBe("Cr24");
  expect(bytes.readUInt32LE(4)).toBe(3);
  const length = bytes.readUInt32LE(8);
  const archive = bytes.subarray(12 + length);
  const fields = (message: Buffer) => {
    const found = new Map<number, Buffer>();
    let at = 0;
    const varint = () => {
      let value = 0;
      for (let shift = 0; ; shift += 7) {
        const byte = message[at++] as number;
        value |= (byte & 127) << shift;
        if (byte < 128) return value;
      }
    };
    while (at < message.length) {
      const tag = varint();
      expect(tag & 7).toBe(2);
      const size = varint();
      found.set(tag >> 3, message.subarray(at, at + size));
      at += size;
    }
    return found;
  };
  const header = fields(bytes.subarray(12, 12 + length));
  const proof = fields(header.get(3) as Buffer);
  const signed = header.get(10000) as Buffer;
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const key = proof.get(1) as Buffer;
  const files: Record<string, string> = {};
  for (let at = 0; archive.readUInt32LE(at) === 0x04034b50; ) {
    const [name, data] = [
      archive.readUInt16LE(at + 26),
      archive.readUInt32LE(at + 18),
    ];
    const from = at + 30 + name;
    const content = archive.subarray(from, from + data);
    expect(archive.readUInt32LE(at + 14)).toBe(crc32(content));
    files[archive.subarray(at + 30, from).toString()] = content.toString();
    at = from + data;
  }
  return {
    key,
    id: (fields(signed).get(1) as Buffer).toString("hex"),
    genuine: verify(
      "sha256",
      Buffer.concat([Buffer.from("CRX3 SignedData\0"), size, signed, archive]),
      createPublicKey({ key, format: "der", type: "spki" }),
      proof.get(2) as Buffer,
    ),
    files,
  };
}
const letters = (hex: string) =>
  [...hex]
    .map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
    .join("");

test("the ordinary Chrome's extension is a signed package next to the profile, named by update.xml", async () => {
  const { home } = await temporaryHome();
  const directory = packagedExtensionDirectory(home);
  expect(await writtenPackageVersion(home)).toBeNull();
  const packed = new Date("2026-12-29T15:21:10Z");
  expect(await writePackagedExtension(home, packed)).toBe(true);
  const version = "1.20816.27635";
  expect(packagedExtensionVersion(packed, null)).toBe(version);
  expect(await writtenPackageVersion(home)).toBe(version);
  expect((await readdir(directory)).sort()).toEqual([
    `lazurio-${version}.crx`,
    "update.xml",
  ]);
  const updates = await readFile(join(directory, "update.xml"), "utf8");
  expect(updates).toContain(`<app appid='${packagedExtensionId}'>`);
  expect(updates).toContain(
    `<updatecheck codebase='file://${directory}/lazurio-${version}.crx' version='${version}' />`,
  );

  const read = readPackage(
    await readFile(join(directory, `lazurio-${version}.crx`)),
  );
  // Chrome checks the proof, and takes the id from the key.
  expect(read.genuine).toBe(true);
  const digest = createHash("sha256")
    .update(read.key)
    .digest("hex")
    .slice(0, 32);
  expect(read.id).toBe(digest);
  expect(letters(digest)).toBe(packagedExtensionId);
  // The policy Machines writes names this id: it never changes.
  expect(packagedExtensionId).toBe("cdijjkfjmkbcidieaadpfhjbhanejlhn");
  // The same extension as the unpacked one, with a worker that also takes a
  // new version right after the browser's start.
  const manifest = JSON.parse(read.files["manifest.json"] ?? "");
  const unpacked = JSON.parse(browserExtensionFiles["manifest.json"] ?? "");
  expect(manifest).toEqual({
    ...unpacked,
    version,
    background: {
      service_worker: expect.stringMatching(/^background-[0-9a-f]{12}\.js$/),
    },
  });
  const [worker, own] = [manifest, unpacked].map(
    (of) => of.background.service_worker as string,
  ) as [string, string];
  expect(worker).not.toBe(own);
  expect(read.files[worker]).toStartWith(browserExtensionFiles[own] ?? "-");
  expect(read.files[worker]).toContain("chrome.runtime.requestUpdateCheck()");
  for (const [file, text] of Object.entries(browserExtensionFiles))
    if (file !== "manifest.json" && file !== own)
      expect(read.files[file]).toBe(text);
  expect(Object.keys(read.files)).toHaveLength(
    Object.keys(browserExtensionFiles).length,
  );
});

test("the extension is packed again only when what it holds changed, under a higher version", async () => {
  const { home } = await temporaryHome();
  const directory = packagedExtensionDirectory(home);
  await writePackagedExtension(home, new Date("2026-12-29T15:21:10Z"));
  const file = join(directory, "update.xml");
  const before = await stat(file);
  // A later release with the same extension: nothing to take, no restart.
  expect(
    await writePackagedExtension(home, new Date("2027-02-01T00:00:00Z")),
  ).toBe(false);
  expect((await stat(file)).mtimeMs).toBe(before.mtimeMs);
  // Another content, as after a release that changed it or went back: later,
  // again within the same two seconds, and after the clock went back.
  for (const [moment, version] of [
    ["2026-12-29T15:21:12Z", "1.20816.27636"],
    ["2026-12-29T15:21:13Z", "1.20816.27637"],
    ["2026-12-01T08:00:00Z", "1.20816.27638"],
  ] as const) {
    const updates = await readFile(file, "utf8");
    await writeFile(
      file,
      updates.replace(packagedExtensionDigest, "0123456789abcdef"),
    );
    expect(await writePackagedExtension(home, new Date(moment))).toBe(true);
    expect(await writtenPackageVersion(home)).toBe(version);
    expect((await readdir(directory)).sort()).toEqual([
      `lazurio-${version}.crx`,
      "update.xml",
    ]);
  }
  // A package that is gone is packed again, under a higher version too.
  await rm(join(directory, "lazurio-1.20816.27638.crx"));
  expect(
    await writePackagedExtension(home, new Date("2026-12-29T15:21:10Z")),
  ).toBe(true);
  expect(await writtenPackageVersion(home)).toBe("1.20816.27639");
});

test("the version of the extension's package always rises, within the numbers Chrome takes", () => {
  const at = (moment: string, before: string | null = null) =>
    packagedExtensionVersion(new Date(moment), before);
  // Up to 65535, also in the last seconds of a day and for the next 125 years.
  expect(at("2026-12-29T00:00:00Z")).toBe("1.20816.0");
  expect(at("2026-12-29T23:59:59Z")).toBe("1.20816.43199");
  expect(at("2149-06-06T23:59:59Z")).toBe("1.65535.43199");
  // The time where it is higher, otherwise the next number.
  expect(at("2026-12-30T00:00:00Z", "1.20816.43199")).toBe("1.20817.0");
  expect(at("2026-12-29T00:00:00Z", "1.20816.0")).toBe("1.20816.1");
  expect(at("2026-12-29T00:00:00Z", "1.20820.7")).toBe("1.20820.8");
  expect(at("2026-12-29T00:00:00Z", "1.20820.65535")).toBe("1.20821.0");
});

test("the policy that installs the extension: every member of it is needed, others may be there", () => {
  const home = "/home/operator";
  const policy = packagedExtensionPolicy(home);
  // What Lazurio Machines writes, word for word.
  expect(policy).toEqual({
    ExtensionSettings: {
      cdijjkfjmkbcidieaadpfhjbhanejlhn: {
        installation_mode: "force_installed",
        update_url:
          "file:///home/operator/.local/share/lazurio-browser/extension-package/update.xml",
        override_update_url: true,
      },
    },
    ChromeVariations: 1,
    DeveloperToolsAvailability: 1,
    CommandLineFlagSecurityWarningsEnabled: false,
  });
  expect(packagedExtensionPolicyPath).toBe(
    "/etc/opt/chrome/policies/managed/lazurio-environment-browser-extension.json",
  );
  const holds = (value: unknown) =>
    holdsPackagedExtension(JSON.stringify(value), home);
  expect(holds(policy)).toBe(true);
  expect(
    holds({
      ...policy,
      ExtensionSettings: {
        ...policy.ExtensionSettings,
        abcdefghijklmnopabcdefghijklmnop: { installation_mode: "allowed" },
      },
      PasswordManagerEnabled: false,
    }),
  ).toBe(true);
  for (const member of Object.keys(policy))
    expect(holds({ ...policy, [member]: undefined })).toBe(false);
  for (const change of [
    { installation_mode: "allowed" },
    { update_url: "https://clients2.google.com/service/update2/crx" },
    { override_update_url: undefined },
  ])
    expect(
      holds({
        ...policy,
        ExtensionSettings: {
          [packagedExtensionId]: {
            ...policy.ExtensionSettings[packagedExtensionId],
            ...change,
          },
        },
      }),
    ).toBe(false);
  for (const text of ["", "{", "null", "[]", "5"])
    expect(holdsPackagedExtension(text, home)).toBe(false);
  // Another person's home is another package.
  expect(holdsPackagedExtension(JSON.stringify(policy), "/home/other")).toBe(
    false,
  );
});

function recorder() {
  const commands: string[][] = [];
  const run: ProcessRunner = async (command) => {
    commands.push([...command]);
    return { exitCode: 0, stdout: "" };
  };
  return { commands, run };
}

test("install and update keep the build the unit says, and write its extension", async () => {
  const { home, env, directory } = await temporaryHome();
  const { commands, run } = recorder();
  const install = () =>
    installEnvironmentBrowser({
      directory,
      hosted: true,
      entry,
      selector,
      run,
      env,
    });
  const unit = join(directory, browserUnit);
  await writeFile(unit, renderBrowserUnit(undefined, "chrome"));
  expect(await install()).toEqual({ state: "enabled" });
  expect(await readFile(unit, "utf8")).toBe(
    renderBrowserUnit(undefined, "chrome"),
  );
  // Unchanged, so the running browser is not restarted.
  expect(
    commands.filter(
      (command) =>
        command.includes(browserUnit) && command[2] === "try-restart",
    ),
  ).toEqual([]);
  expect(await writtenPackageVersion(home)).not.toBeNull();
  expect(await environmentExtension(home, "chrome")).toEqual({
    id: packagedExtensionId,
    version: await writtenPackageVersion(home),
  });
  // Either build's own scope is refused.
  for (const scope of [
    "app-org.chromium.Chromium-.scope.d",
    "app-com.google.Chrome-.scope.d",
  ])
    expect(
      await readFile(join(directory, scope, "50-lazurio.conf"), "utf8"),
    ).toBe(`${unitMarker}\n[Unit]\nRefuseManualStart=yes\n`);
  // An earlier release's text of the same build is rewritten and restarted.
  await writeFile(unit, `${renderBrowserUnit(undefined, "chrome")}# earlier\n`);
  commands.length = 0;
  expect(await install()).toEqual({ state: "enabled" });
  expect(browserBuildOf(await readFile(unit, "utf8"))).toBe("chrome");
  expect(commands).toContainEqual([
    "systemctl",
    "--user",
    "try-restart",
    browserUnit,
  ]);
  // Without a unit the browser is Chrome for Testing, as before. Its unpacked
  // extension has the id of its directory's real path.
  await rm(unit);
  expect(await install()).toEqual({ state: "enabled" });
  expect(await readFile(unit, "utf8")).toBe(renderBrowserUnit());
  const link = join(home, "link");
  await symlink(home, link);
  expect(await environmentExtension(link, "testing")).toEqual({
    id: browserExtensionIdOf(browserExtensionDirectory(home)),
    version: JSON.parse(browserExtensionFiles["manifest.json"] as string)
      .version,
  });
});

test("while a change of the build holds the browser, install and update leave it alone", async () => {
  const { home, env, directory } = await temporaryHome();
  const { commands, run } = recorder();
  const install = (lockTimeoutMs?: number) =>
    installEnvironmentBrowser({
      directory,
      hosted: true,
      entry,
      selector,
      run,
      env,
      ...(lockTimeoutMs === undefined ? {} : { lockTimeoutMs }),
    });
  const lock = await lockBrowser(home, 0);
  const busy = await install(0);
  expect(busy).toMatchObject({ state: "failed", step: "lock" });
  expect(busy).toHaveProperty(
    "next",
    expect.stringContaining("Another command"),
  );
  expect(commands).toEqual([]);
  expect(await readdir(directory)).toEqual([]);
  // It waits for a holder that ends.
  const waiting = install();
  await Bun.sleep(150);
  expect(commands).toEqual([]);
  await lock.release();
  expect(await waiting).toEqual({ state: "enabled" });
});

test("a copy of the profile goes after its days, and what a cut-off change left goes at once", async () => {
  const { home, env, directory } = await temporaryHome();
  const paths = {
    profile: browserProfileDirectory(home),
    chrome: profileCopyDirectory(home, "chrome"),
    testing: profileCopyDirectory(home, "testing"),
    partial: unfinishedCopyDirectory(home, "chrome"),
    failed: failedProfileDirectory(home),
  };
  const fill = async () => {
    for (const path of Object.values(paths)) {
      await mkdir(join(path, "Default"), { recursive: true });
      await writeFile(join(path, "Default", "Cookies"), "x");
    }
  };
  const left = async () =>
    (await readdir(dirname(paths.profile)))
      .filter((name) => name.startsWith("profile"))
      .sort();
  // Beside the profile, so with its readers, and wiped with its folder.
  expect(new Set(Object.values(paths).map((path) => dirname(path))).size).toBe(
    1,
  );
  await fill();
  // The copies' time has fractions of a millisecond, `Date.now()` has none. One
  // more is surely after them: else a copy of the same millisecond is newer
  // than `now`, and three days later two whole days old.
  const now = Date.now() + 1;
  expect(await profileCopies(home, now + 3 * day)).toEqual([
    { path: paths.testing, days: 3 },
    { path: paths.chrome, days: 3 },
  ]);
  await removeOldProfileCopies(home, now + (profileCopyDays - 1) * day);
  expect(await left()).toEqual([
    "profile",
    "profile-before-chrome",
    "profile-before-testing",
  ]);
  await fill();
  await removeOldProfileCopies(home, now + (profileCopyDays + 1) * day);
  expect(await left()).toEqual(["profile"]);
  // Every install and update does it, today's copies stay.
  await fill();
  await installEnvironmentBrowser({
    directory,
    hosted: true,
    entry,
    selector,
    run: recorder().run,
    env,
  });
  expect(await left()).toEqual([
    "profile",
    "profile-before-chrome",
    "profile-before-testing",
  ]);
});

/** Doctor's look at an Environment whose browser is `chrome`. */
async function observing(
  options: Readonly<{
    files?: Readonly<Record<string, string>>;
    /** When the running program and the one on disk were built. */
    running?: number | undefined;
    installed?: number | undefined;
    now?: number;
    build?: "testing" | "chrome" | undefined;
  }>,
) {
  const { home, env, directory } = await temporaryHome();
  const files: Record<string, string> = {
    [join(directory, browserUnit)]: renderBrowserUnit(
      undefined,
      options.build ?? "chrome",
    ),
    ...options.files,
  };
  const observe = () =>
    observeEnvironmentBrowser({
      platform: "linux",
      env,
      supervised: true,
      hosted: async () => true,
      entry,
      run: async (command) => ({
        exitCode: 0,
        stdout: command.includes("--property=MainPID")
          ? "4242\n"
          : "LoadState=loaded\nActiveState=active\n",
      }),
      fetch: async () => Response.json({ Browser: "Chrome/159.0.8154.112" }),
      read: async (path) => {
        const text = files[path];
        if (text === undefined)
          throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return text;
      },
      modified: async (path) => {
        const found =
          path === "/proc/4242/exe"
            ? options.running
            : path === ordinaryChrome
              ? options.installed
              : undefined;
        if (found === undefined) throw new Error("ENOENT");
        return found;
      },
      ...(options.now === undefined ? {} : { now: options.now }),
    });
  return { home, observe };
}

test("doctor: a running ordinary Chrome older than 35 days waits for a restart, or its updates do not come", async () => {
  const now = Date.parse("2027-03-01T12:00:00Z");
  const ago = (days: number) => now - days * day;
  const seen = async (
    running?: number,
    installed?: number,
    build?: "testing" | "chrome",
  ) => (await observing({ now, build, running, installed })).observe();
  expect(await seen(ago(35), ago(35))).toEqual({ outcome: "ok" });
  // The system brought a newer one; it runs from the browser's next start.
  expect(await seen(ago(36), ago(2))).toEqual({
    outcome: "warn",
    reason: "browser-restart-due",
    context: { days: 36, toolVersion: "159.0.8154.112" },
  });
  // A newer one that came lately is no reason to restart yet.
  expect(await seen(ago(20), ago(1))).toEqual({ outcome: "ok" });
  // Nothing newer came for that long: a list of packages would say nothing.
  for (const installed of [ago(36), undefined])
    expect(await seen(ago(36), installed)).toEqual({
      outcome: "warn",
      reason: "browser-updates-missing",
      context: { days: 36, toolVersion: "159.0.8154.112" },
    });
  // Unknown is no finding, and nothing here updates Chrome for Testing.
  expect(await seen()).toEqual({ outcome: "ok" });
  expect(await seen(ago(300), ago(300), "testing")).toEqual({ outcome: "ok" });
});

test("doctor: the policy of the blocked pages is read where the build reads it", async () => {
  const base = "vm-01.example.lazurio.io";
  const mapped = {
    "/proc/4242/cmdline": `/opt/google/chrome/chrome --host-resolver-rules=${browserResolverRule({ port: 4443, base })} about:blank\0`,
  };
  const complete = JSON.stringify({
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
  for (const [build, own, other] of [
    ["chrome", ordinaryChromePolicyPath, browserPolicyPath],
    ["testing", browserPolicyPath, ordinaryChromePolicyPath],
  ] as const) {
    expect(
      await (
        await observing({ build, files: { ...mapped, [own]: complete } })
      ).observe(),
    ).toEqual({ outcome: "ok" });
    expect(
      await (
        await observing({ build, files: { ...mapped, [other]: complete } })
      ).observe(),
    ).toEqual({
      outcome: "warn",
      reason: "browser-policy-missing",
      context: { path: own },
    });
  }
  expect(ordinaryChromePolicyPath).toBe(
    "/etc/opt/chrome/policies/managed/lazurio-environment-browser.json",
  );
});

test("doctor: a copy of the profile nobody removed is a warning", async () => {
  const now = Date.now() + 14 * day + 60_000;
  const { home, observe } = await observing({ now });
  expect(await observe()).toEqual({ outcome: "ok" });
  await mkdir(profileCopyDirectory(home, "chrome"), { recursive: true });
  expect(await observe()).toEqual({
    outcome: "warn",
    reason: "browser-profile-copy-left",
    context: { days: 14 },
  });
});
