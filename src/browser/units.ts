import { mkdir, readFile, readlink, realpath, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { writeDurableFile } from "../update/durable-file";
import { layout } from "../update/layout";
import type { ProcessRunner } from "../update/self-check";
import {
  detectServiceControl,
  serviceCommandTimeoutMs,
  serviceEnvironment,
  systemctl,
  systemdQuote,
  unitMarker,
  unitPath,
  userUnitDirectory,
} from "../update/service-control";
import { unreadableHolderFiles } from "./contract/node";
import { browserBounds } from "./contract/pure";
import { isGithubLogin } from "./people/cookies";
import {
  browserExtensionDigest,
  browserExtensionDirectory,
  browserExtensionIdOf,
  writeBrowserExtension,
  writtenExtensionVersion,
} from "./people/extension";
import {
  packagedExtensionDigest,
  packagedExtensionId,
  writePackagedExtension,
  writtenPackageVersion,
} from "./people/extension-package";
import {
  type BrowserBuild,
  browserProfileDirectory,
  lockBrowser,
  profileCopies,
  profileCopyDays,
  removeOldProfileCopies,
} from "./profile";

export { type BrowserBuild, browserProfileDirectory };

/** The Environment browser of a Remote Environment (root decision 0191,
 * decisions F38 and F39): one virtual screen, one Chromium with one
 * persistent profile that every thread, agent and bot of the Environment
 * shares, and the people's view, where one tab of a person is one remote
 * tab. Three installer units, converged like the Codex app-server unit (F29):
 * written when their text differs, enabled and started. `install` and
 * `update` never stop the screen; they restart the browser only when its own
 * unit changed (a new flag or a new extension, F39 point 10), since that
 * closes every agent's window. Machines delivers the packages (Xvfb, Chrome
 * for Testing through agent-browser) and the gateway route; the Platform
 * owns what runs. */
export const displayUnit = "lazurio-display.service";
export const browserUnit = "lazurio-browser.service";
export const browserViewUnit = "lazurio-browser-view.service";
export const browserUnits = [
  displayUnit,
  browserUnit,
  browserViewUnit,
] as const;
export type BrowserUnit = (typeof browserUnits)[number];

/** The Environment's one virtual screen. The desktop of the second wave
 * (0191 point 8) shows this screen; Computer Use works on it. */
export const browserDisplay = ":1";
const screen = "1920x1080x24";
const displaySocket = "/tmp/.X11-unix/X1";

/** The browser's DevTools port, on loopback only (Chrome binds 127.0.0.1 for
 * `--remote-debugging-port`). Never routed by the gateway: whoever reaches
 * it reaches every sign-in of the Environment. The contract's
 * (`browserBounds.devtoolsPort`, F50 C14). */
export const browserCdpPort = browserBounds.devtoolsPort;

/** The virtual screen; no window grows past it. */
export const browserScreenSize = Object.freeze({ width: 1920, height: 1080 });

/** The gateway's loopback entry for the Environment browser itself
 * (LazurioPlatform#504, F39's addendum of 2026-10-18): its port
 * (`entry.browser.local_port`) and the Environment's own name, `<base>` of
 * every `https://<app>.<base>` (from `entry.modules.origin_template`). It
 * serves this Environment's own apps and modules without a sign-in, because
 * the Environment browser never holds a Lazurio session, and answers the
 * bare `<base>` with the hand-off to the person's own browser. */
export type BrowserLocalEntry = Readonly<{ port: number; base: string }>;

/** What the gateway tells the Environment about the view, from the handover
 * (`entry.browser`, Machines): where the person reaches it, the loopback
 * port the view service listens on and, where the gateway runs it, its
 * loopback entry for the browser itself (`local`). Never derived by
 * convention. */
export type BrowserEntry = Readonly<{
  origin: string;
  listenPort: number;
  local?: BrowserLocalEntry;
}>;

const dnsLabel = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const moduleTemplate = new RegExp(
  `^https://\\{module\\}\\.(${dnsLabel}(?:\\.${dnsLabel})+)$`,
);

/** The Environment's own name from the handover's module origin template
 * (`https://{module}.<base>`): `<base>`, which must have at least three
 * labels (`<environment>.<organization>.lazurio.io`, or a personal
 * `<slug>.lazurio.io`), so a rule for it can never cover all of
 * `lazurio.io` or a top-level domain. Null for anything else. */
export function environmentBaseOf(originTemplate: unknown): string | null {
  if (typeof originTemplate !== "string" || originTemplate.length > 270)
    return null;
  const base = moduleTemplate.exec(originTemplate)?.[1];
  return base !== undefined && base.split(".").length >= 3 ? base : null;
}

/** The loopback entry from the handover's members, or none: a port of the
 * schema's range and a base `environmentBaseOf` accepts. */
export function browserLocalEntry(
  localPort: unknown,
  originTemplate: unknown,
): BrowserLocalEntry | undefined {
  const base = environmentBaseOf(originTemplate);
  if (
    base === null ||
    !Number.isInteger(localPort) ||
    (localPort as number) < 1024 ||
    (localPort as number) > 65535
  )
    return undefined;
  return Object.freeze({ port: localPort as number, base });
}

/** Chrome's resolver rule for the loopback entry (#504): every name of this
 * Environment, `*.<base>` and the bare `<base>`, resolves to the gateway's
 * loopback entry and its port. Chrome's `*.<base>` does not cover `<base>`
 * itself, so both are named. The URL, its Host, its cookies and its TLS name
 * stay the page's own; only where Chrome connects changes. Other
 * Environments, the Dashboard and the sign-in service resolve as before,
 * where the browser's policy blocks them (Machines). A proxy changes nothing
 * here: Chrome asks a proxy by the URL's name, before it resolves, and a
 * guest whose environment forces one already lists `<base>` and `.<base>` in
 * its `no_proxy` (Machines#586); `--proxy-bypass-list` would be ignored,
 * since Chrome reads it only with `--proxy-server`. */
export function browserResolverRule(local: BrowserLocalEntry): string {
  const target = `127.0.0.1:${local.port}`;
  return `MAP *.${local.base} ${target},MAP ${local.base} ${target}`;
}

/** The browser's flags: `browserFlags`, for the ordinary Chrome without those
 * that load an unpacked extension, and with the loopback entry its resolver
 * rule. */
export function browserLaunchFlags(
  local?: BrowserLocalEntry,
  build: BrowserBuild = "testing",
): readonly string[] {
  return Object.freeze([
    ...browserFlags.filter(
      (flag) => build === "testing" || !unpackedExtensionFlags.includes(flag),
    ),
    ...(local === undefined
      ? []
      : [`--host-resolver-rules=${browserResolverRule(local)}`]),
  ]);
}

/** One flag as a word of the unit's `sh -c '…'`: as it is, or in double
 * quotes when it holds a space or a `*`. No flag holds a quote, `$`, a
 * backquote or a backslash (`environmentBaseOf`). */
const shellWord = (flag: string) =>
  /^[A-Za-z0-9_%=.,:/+-]+$/.test(flag) ? flag : `"${flag}"`;

// Chrome for Testing as agent-browser installs it under the operator's home
// (Machines: `agent-browser install`): the only path Machines' AppArmor
// profile `agent-browser-chrome` admits, so the sandbox works. The newest
// version wins (`sort -V`); none at all ends with EX_CONFIG (78), which the
// unit does not restart, so `lazurio doctor` sees the failure instead of a
// loop. `$$` is systemd's escape of a literal `$`.
const chromeCandidates = [
  "%h/.agent-browser/browsers/chrome-*/chrome",
  "%h/.agent-browser/browsers/chrome-*/chrome-linux64/chrome",
];

/** The ordinary Chrome of Google's package `google-chrome-stable`: the program
 * itself, not its wrapper `google-chrome`, so Chrome is the unit's main
 * process. The package brings its own AppArmor profile for this path. */
export const ordinaryChrome = "/opt/google/chrome/chrome";

/** First line of the browser's unit for the ordinary Chrome, and so the one
 * place that says which build an Environment runs. On purpose it is not
 * `unitMarker`: a Lazurio from before this build takes the unit for someone
 * else's and leaves it alone. After a return to such a version it would
 * otherwise start its older Chrome for Testing over this profile, which
 * deletes data the newer Chrome wrote and signs its Google accounts out
 * (measured, #978). */
const ordinaryChromeMarker =
  "# Written by `lazurio install` for the ordinary Chrome; rewritten by it, so edit a drop-in instead.";

/** Which build a browser unit runs; null for a unit someone else wrote. */
export const browserBuildOf = (unit: string): BrowserBuild | null =>
  unit.startsWith(ordinaryChromeMarker)
    ? "chrome"
    : unit.startsWith(unitMarker)
      ? "testing"
      : null;

/** How the ordinary Chrome stops. A stop of the unit signals every process at
 * once, and Chrome then loses what it kept in memory: the cookies and the
 * storage of about the last 30 s. So only the main process is asked, and the
 * stop waits, 8 s at most, while the others write and end on their own
 * (measured on 159, #978: nothing lost in 5 of 5 stops, 0.2 s each). */
const ordinaryChromeStop = [
  '[ -z "$$MAINPID" ] || kill -TERM "$$MAINPID"',
  "g=/sys/fs/cgroup$$(cut -d: -f3 /proc/self/cgroup)/cgroup.procs",
  "i=0",
  'while [ $$i -lt 80 ] && grep -qs ^chrome $$(sed "s,.*,/proc/&/comm," "$$g"); do i=$$((i+1)); sleep 0.1; done',
].join("; ");

/** Where Chrome keeps the last session of the profile's one user (`Default`),
 * in the unit's `%h` form: the tabs it reopens when it starts. */
const browserSessionsDirectory = join(
  browserProfileDirectory("%h"),
  "Default",
  "Sessions",
);

/** What the browser leaves to the rest of the Environment whatever its size
 * (root decision 0195 point 22): the core, agents, Modules and builds. */
const browserMemoryReserve = 4 * 1024 ** 3;

/** The browser's limit never goes below this share of the Environment's
 * memory: the unit's own `MemoryMax`, and the limit wherever a start cannot
 * compute more. */
const browserMemoryFloorPercent = 30;

/** Before each start, the browser's limit for this boot (root decision 0195
 * point 22): `MemTotal` from `/proc/meminfo`, the memory the Environment's
 * system sees, so the reserve stays whole, minus `browserMemoryReserve`, and
 * never below `browserMemoryFloorPercent`. Set in bytes on the unit's own
 * name (`%n`) with `set-property --runtime`, which holds until the guest
 * restarts and lives in the user manager's runtime directory, never in the
 * unit file the installer compares. The unit's text therefore stays the same
 * on every Environment, and a resized Environment (its guest restarts)
 * starts its browser with the new limit. Measured on systemd 255 (PR
 * evidence): from the unit's own ExecStartPre the call returns at once while
 * the unit is activating; it sets `memory.max` of the cgroup the browser then
 * runs in; `daemon-reload` keeps it; every start computes it again. A
 * meminfo without a positive `MemTotal` in kB sets nothing. */
const browserMemoryLimit = [
  "m=",
  'while read -r k v u; do [ "$$k" = MemTotal: ] && [ "$$u" = kB ] && m=$$v; done < /proc/meminfo',
  'case $$m in ""|0*|*[!0-9]*) exit 1;; esac',
  "t=$$((m*1024))",
  `b=$$((t-${browserMemoryReserve}))`,
  `f=$$((t*${browserMemoryFloorPercent}/100))`,
  "[ $$b -gt $$f ] || b=$$f",
  "exec systemctl --user set-property --runtime %n MemoryMax=$$b",
].join("; ");

/** The browser's memory budget (root decision 0195 points 4 and 22, plan
 * DEV-6656), so heavy pages cost only the browser's tabs, never the
 * Launchpad, T3 Code or a Module. On 2026-10-10 one Environment of 8 GiB
 * froze with a browser of about 2 GiB, and another thrashed with one of
 * 4.7 GiB.
 * - The limit is the Environment's memory minus 4 GiB, at least 30 %: the
 *   browser is a key capability of the Environment, so its limit grows with
 *   it, while the reserve stays whole. About 3.75 GiB on the base Environment
 *   of 8 GiB, 11.6 GiB on one of 16 GiB; under about 5.7 GiB the 30 % stays.
 *   At 30 % the kernel ended about 80 renderers of an Environment of 8 GiB in
 *   7 days (LazurioPlatform#525). `MemoryMax=30%` is the floor and the
 *   fallback; the optional ExecStartPre after it (`browserMemoryLimit`)
 *   raises it before each start. It is a cap, not a reservation: memory the
 *   browser does not use serves the rest, tabs fall asleep under memory
 *   pressure before the limit (decision F57), and Machines' protection of
 *   the core stays. At the limit the kernel first reclaims the browser's own
 *   memory (into swap, where there is swap), then ends a process inside the
 *   browser.
 * - `MemorySwapMax=20%`: what the browser may move to swap, relative to the
 *   Environment's memory as systemd 255 resolves it. Swap in memory (zram)
 *   is not charged to the browser, so without it the browser could fill it.
 * - No `MemoryHigh`: without swap, a process past it stays throttled just
 *   above it for minutes, never reaches `MemoryMax`, and every process of the
 *   browser that allocates waits with it (measured on systemd 255). The hard
 *   limit ends the heaviest tab instead.
 * - `OOMPolicy=continue`: a process the kernel ends is mostly one tab's
 *   renderer, and only that tab goes. systemd's default (`stop`) turned one
 *   such tab into a restart of the whole browser.
 * - `OOMScoreAdjust=250`: the user manager gives every user service 200, and
 *   Chrome gives each tab's renderer 300. The rest of the browser between them
 *   makes the kernel's order a tab first, then the browser, then a Module. */
const browserMemoryBudget = Object.freeze([
  `MemoryMax=${browserMemoryFloorPercent}%`,
  `ExecStartPre=-/bin/sh -c '${browserMemoryLimit}'`,
  "MemorySwapMax=20%",
  "OOMPolicy=continue",
  "OOMScoreAdjust=250",
]);

/** What keeps Chrome in its unit, so the budget above holds. At its start
 * Chrome asks the user manager for a scope of its own
 * (`app-org.chromium.Chromium-<pid>.scope`, the ordinary Chrome
 * `app-com.google.Chrome-<pid>.scope`) and moves there: Chrome for Testing
 * 156 its main process, 159 every process (measured, #978). The unit's memory
 * limit, the memory pressure the view reads and the memory Přehled shows do
 * not reach that scope. These drop-ins for the scopes' prefixes make the
 * manager refuse them: Chrome logs the refusal and stays in the unit. A
 * browser that an agent starts for itself asks for the same name, so it stays
 * in the agent's own group and under the agents' limit. */
const browserScopeDropIns = [
  "app-org.chromium.Chromium-.scope.d",
  "app-com.google.Chrome-.scope.d",
].map((directory) => join(directory, "50-lazurio.conf"));
const browserScopeRefusal = [
  unitMarker,
  "[Unit]",
  "RefuseManualStart=yes",
  "",
].join("\n");

/** What loads the extension into Chrome for Testing. The ordinary Chrome
 * ignores `--load-extension`: it gets the same extension packed, by a managed
 * policy (`people/extension-package.ts`). */
const unpackedExtensionFlags: readonly string[] = [
  "--load-extension=%h/.local/share/lazurio-browser/extension",
  "--disable-features=DisableLoadExtensionCommandLineSwitch",
];

/** Chrome's flags, one per line of the docs (decisions F38 and F39):
 * - the persistent profile and loopback DevTools;
 * - no first-run or default-browser questions, nobody answers them;
 * - `--password-store=basic`: no desktop keyring on a virtual screen;
 * - no background throttling: an agent's window keeps working while the
 *   person watches another one;
 * - no crash-restore bubble after a restart of the unit. The bubble's
 *   question is answered with yes: Chrome then reopens the last session even
 *   after a crash, which is why the unit removes it before each start;
 * - the first window at a thread window's size;
 * - permission prompts are denied, never shown where nobody sees them;
 * - the Lazurio extension (a window per tab, passkeys declined), with the
 *   feature that turns `--load-extension` off in branded builds disabled;
 * - WebMCP: a page may register its tools (`document.modelContext`) and an
 *   agent lists and calls them over DevTools (`agent-browser webmcp
 *   list|invoke`). Chrome has both only behind these features, which
 *   agent-browser turns on only for a Chrome it starts itself, never for this
 *   one on port 9222. The page's part is `WebMCPTesting` up to Chrome 156 and
 *   `WebMCP` from 157 on; Chrome ignores the name it does not have (measured
 *   on 156, 157, 158 and 159, #978). A tool runs in its page with that page's
 *   session, so it gives an agent speed, not rights. */
export const browserFlags = Object.freeze([
  "--user-data-dir=%h/.local/share/lazurio-browser/profile",
  `--remote-debugging-port=${browserCdpPort}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--password-store=basic",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  "--hide-crash-restore-bubble",
  // A thread's window until a person's view resizes it (F39 point 3): the
  // contract's page area in its window (`browserBounds`, F50 C14).
  `--window-size=${browserBounds.window.width},${browserBounds.window.height}`,
  "--deny-permission-prompts",
  ...unpackedExtensionFlags,
  "--enable-features=WebMCP,WebMCPTesting,DevToolsWebMCPSupport",
]);

/** The screen: Xvfb on `:1`, no TCP. `Type=simple` and a start that waits
 * for the screen's socket, so the browser after it finds the screen. */
export function renderDisplayUnit(): string {
  return [
    unitMarker,
    "[Unit]",
    "Description=Lazurio Environment display: the virtual screen of the Environment browser",
    "ConditionFileIsExecutable=/usr/bin/Xvfb",
    "",
    "[Service]",
    "Type=simple",
    `ExecStart=/usr/bin/Xvfb ${browserDisplay} -screen 0 ${screen} -nolisten tcp`,
    `ExecStartPost=/bin/sh -c 'i=0; while [ ! -S ${displaySocket} ]; do i=$$((i+1)); [ $$i -gt 100 ] && exit 1; sleep 0.1; done'`,
    "Restart=on-failure",
    "RestartSec=2",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

/** The browser's language and time zone (F39's addendum of 2026-12-04): the
 * unit reads them from this file of the browser's own folder, which
 * convergence writes from the Folder's language (`browserLocaleText`). The
 * unit's text never depends on the language, so a changed language restarts
 * no browser; it applies at the browser's next start (a release, a restart
 * of the Environment, a crash or the person closing it). */
export const browserLocaleFile = ".local/share/lazurio-browser/locale.env";

/** A Folder's language, as the browser takes it. */
export type BrowserLocale = "cs" | "en";

/** The environment file of a Folder language: the language Chrome speaks
 * and sends (`--lang`, `--accept-lang`, read by the unit's command), its
 * texts' language (`LANGUAGE`) and the time zone, by one rule while the
 * Folder records no zone: Czech is `Europe/Prague`, English `UTC`. Unknown
 * or none is English. Only the browser's process gets these; the machine,
 * its logs and the agents stay in UTC. */
export function browserLocaleText(locale: BrowserLocale | null): string {
  const czech = locale === "cs";
  return [
    `LAZURIO_BROWSER_LANG=${czech ? "cs-CZ" : "en-US"}`,
    `LAZURIO_BROWSER_ACCEPT_LANG=${czech ? "cs-CZ,cs,en-US,en" : "en-US,en"}`,
    `LANGUAGE=${czech ? "cs" : "en"}`,
    `TZ=${czech ? "Europe/Prague" : "UTC"}`,
    "",
  ].join("\n");
}

/** The browser: the newest Chrome for Testing or the ordinary Chrome
 * (`BrowserBuild`), headed on the screen, `exec` so Chrome is the unit's main
 * process. Bound to the screen; restarted whenever it ends (a person closing
 * the last window included), except when there is no Chrome to run. The
 * extension's digest is part of the text, so a new extension is a changed
 * unit, which restarts the browser. Its text names no size of the
 * Environment: each start computes the browser's memory limit
 * (`browserMemoryBudget`), so a resize changes no unit.
 *
 * It starts without the tabs of the last session (root decision 0195 point
 * 4). Chrome for Testing reopens them by itself on Linux: after a clean exit,
 * after systemd's stop and, with the hidden crash bubble, after a crash. Each
 * restart then loaded the same heavy pages that had filled the memory, and no
 * one owned them: their target ids are new, so no thread's window and no
 * person's view knows them. Removing the session before the start is the one
 * place that covers every way the browser ends; the rest of the profile, with
 * the Environment's sign-ins, stays. Optional (`-`): should the removal ever
 * fail, a browser with old tabs is better than none. Threads open their
 * windows again with `lazurio browser window`. */
export function renderBrowserUnit(
  local?: BrowserLocalEntry,
  build: BrowserBuild = "testing",
): string {
  const ordinary = build === "chrome";
  const command = [
    ordinary
      ? `b=${ordinaryChrome}`
      : `b=$$(ls -d ${chromeCandidates.join(" ")} 2>/dev/null | sort -V | tail -n 1)`,
    '[ -x "$$b" ] || exit 78',
    // The language from the environment file (`browserLocaleFile`), English
    // without one; `$$` keeps the expansion for the shell.
    `exec "$$b" ${browserLaunchFlags(local, build).map(shellWord).join(" ")} --lang="$\${LAZURIO_BROWSER_LANG:-en-US}" --accept-lang="$\${LAZURIO_BROWSER_ACCEPT_LANG:-en-US,en}" about:blank`,
  ].join("; ");
  return [
    ordinary ? ordinaryChromeMarker : unitMarker,
    "[Unit]",
    "Description=Lazurio Environment browser: one Chromium shared by the Environment's agents",
    `BindsTo=${displayUnit}`,
    `After=${displayUnit}`,
    "",
    "[Service]",
    "Type=simple",
    `Environment=DISPLAY=${browserDisplay}`,
    // What the package's wrapper tells Chrome: its release channel.
    ...(ordinary ? ["Environment=CHROME_VERSION_EXTRA=stable"] : []),
    `Environment=LAZURIO_BROWSER_EXTENSION=${ordinary ? packagedExtensionDigest : browserExtensionDigest}`,
    `EnvironmentFile=-%h/${browserLocaleFile}`,
    `ExecStartPre=-/bin/rm -rf ${browserSessionsDirectory}`,
    `ExecStart=/bin/sh -c '${command}'`,
    ...(ordinary ? [`ExecStop=-/bin/sh -c '${ordinaryChromeStop}'`] : []),
    "Restart=always",
    "RestartSec=3",
    "RestartPreventExitStatus=78",
    ...browserMemoryBudget,
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

/** The one line that says which installation, port and origin the view
 * serves. */
export const browserViewExecStart = (entry: BrowserEntry, selector: string) =>
  `ExecStart=${[
    selector,
    "browser",
    "serve",
    "--port",
    String(entry.listenPort),
    "--origin",
    entry.origin,
  ]
    .map(systemdQuote)
    .join(" ")}`;

/** The view: the Platform's own people's view (decision F39), this
 * installation's `lazurio browser serve` on the entry's loopback port for the
 * gateway's origin. A long-running service, restarted whenever it ends. */
export function renderBrowserViewUnit(
  entry: BrowserEntry,
  selector: string,
): string {
  return [
    unitMarker,
    "[Unit]",
    "Description=Lazurio Environment browser view: one tab of a person is one tab of the Environment browser",
    `After=${browserUnit}`,
    "",
    "[Service]",
    "Type=simple",
    `Environment=PATH=${unitPath}`,
    browserViewExecStart(entry, selector),
    "Restart=always",
    "RestartSec=2",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

export function renderBrowserUnits(
  entry: BrowserEntry,
  selector: string,
  build: BrowserBuild = "testing",
): Readonly<Record<BrowserUnit, string>> {
  return Object.freeze({
    [displayUnit]: renderDisplayUnit(),
    [browserUnit]: renderBrowserUnit(entry.local, build),
    [browserViewUnit]: renderBrowserViewUnit(entry, selector),
  });
}

/** What `lazurio install` or `lazurio update` did with the Environment
 * browser's units. Never a reason for either to fail. */
export type EnvironmentBrowser =
  /** Written (or already identical), enabled and started. */
  | Readonly<{ state: "enabled" }>
  /** Not the declared operator of a Machine handover: nothing written. */
  | Readonly<{ state: "skipped-not-hosted" }>
  /** The handover has no `entry.browser`: the gateway routes no view, so the
   * Environment has no browser to run; nothing written or stopped. */
  | Readonly<{ state: "skipped-not-declared" }>
  /** A unit of one of these names the installer did not write. */
  | Readonly<{ state: "foreign-unit"; unit: BrowserUnit; next: string }>
  | Readonly<{ state: "failed"; step: BrowserUnitsStep; next: string }>;

/** Where the installer stopped; `lock` when another command works with the
 * browser (`lockBrowser`) and did not end in time. */
type BrowserUnitsStep = "lock" | "unit" | "reload" | "enable" | "start";

const foreignNext = (unit: BrowserUnit) =>
  `A unit ${unit} that lazurio install did not write is left unchanged, so the Environment browser is not set up. To have lazurio install manage it, remove that file and run the same install again.`;
const failedNext = `The Environment browser is not set up to start with this Environment; the Launchpad is not affected. Read systemctl --user status ${browserUnits.join(" ")}, then run the same install again.`;
const busyNext =
  "Another command is changing the Environment browser now, so this one left it alone. Run the same install again when that command ends.";

export const environmentBrowserFailed = (
  step: BrowserUnitsStep,
): EnvironmentBrowser =>
  Object.freeze({
    state: "failed",
    step,
    next: step === "lock" ? busyNext : failedNext,
  });

type BrowserUnitsInput = Readonly<{
  directory: string;
  entry: BrowserEntry;
  /** This installation's `lazurio`, which the view unit runs. */
  selector: string;
  run: ProcessRunner;
  env: Readonly<Record<string, string | undefined>>;
  /** The Folder's language (F39's addendum of 2026-12-04); null when it
   * cannot be read, and then the browser speaks English. */
  locale?: BrowserLocale | null;
}>;

/** How long the installer waits for a command that works with the browser.
 * Another installer ends in seconds; a change of the build takes minutes,
 * writes the units itself and starts the browser. */
const installLockMs = 30_000;

/** The Environment browser on the build its unit says (`browserBuildOf`),
 * Chrome for Testing where there is no unit yet. Only `lazurio browser build`
 * changes the build. */
export async function installEnvironmentBrowser(
  input: Omit<BrowserUnitsInput, "entry"> &
    Readonly<{
      hosted: boolean;
      entry: BrowserEntry | undefined;
      lockTimeoutMs?: number;
    }>,
): Promise<EnvironmentBrowser> {
  const { entry } = input;
  if (!input.hosted) return Object.freeze({ state: "skipped-not-hosted" });
  if (entry === undefined)
    return Object.freeze({ state: "skipped-not-declared" });
  const home = input.env.HOME;
  if (home === undefined || !home.startsWith("/"))
    return environmentBrowserFailed("unit");
  const lock = await lockBrowser(
    home,
    input.lockTimeoutMs ?? installLockMs,
  ).catch(() => null);
  if (lock === null) return environmentBrowserFailed("lock");
  try {
    await removeOldProfileCopies(home).catch(() => {});
    const unit = await readFile(
      join(input.directory, browserUnit),
      "utf8",
    ).catch(() => "");
    return await convergeBrowserUnits(
      { ...input, entry },
      browserBuildOf(unit) ?? "testing",
    );
  } finally {
    await lock.release();
  }
}

/** Under the lock: write what differs, reread the manager once, enable and
 * start all three. `start` of an active unit changes nothing, so the screen
 * keeps running across every install and update. The view is restarted when
 * its own text changed (a new installation path, port or origin): a viewer
 * reconnects. The browser is restarted when its own text changed (F39 point
 * 10): its windows close, agents open theirs again, the profile keeps its
 * sign-ins. */
export async function convergeBrowserUnits(
  input: BrowserUnitsInput,
  build: BrowserBuild,
): Promise<EnvironmentBrowser> {
  const failed = environmentBrowserFailed;
  const command = { run: input.run, env: input.env };
  const texts = renderBrowserUnits(input.entry, input.selector, build);
  const changed: BrowserUnit[] = [];
  let reload = false;
  try {
    const home = input.env.HOME;
    if (home === undefined || !home.startsWith("/")) return failed("unit");
    await (build === "chrome"
      ? writePackagedExtension(home)
      : writeBrowserExtension(home));
    // The language goes into its own file, never into a unit's text: a
    // changed language rewrites only this file and restarts nothing.
    await writeWhenDifferent(
      join(home, browserLocaleFile),
      browserLocaleText(input.locale ?? null),
    );
    for (const unit of browserUnits) {
      const existing = await readFile(
        join(input.directory, unit),
        "utf8",
      ).catch((error: NodeJS.ErrnoException) => {
        if (error?.code === "ENOENT") return undefined;
        throw error;
      });
      if (
        existing !== undefined &&
        !(unit === browserUnit
          ? browserBuildOf(existing) !== null
          : existing.startsWith(unitMarker))
      )
        return Object.freeze({
          state: "foreign-unit",
          unit,
          next: foreignNext(unit),
        });
      if (existing !== texts[unit]) changed.push(unit);
    }
    for (const unit of changed)
      await writeDurableFile(input.directory, unit, Buffer.from(texts[unit]));
    for (const dropIn of browserScopeDropIns)
      if (
        await writeWhenDifferent(
          join(input.directory, dropIn),
          browserScopeRefusal,
        )
      )
        reload = true;
    reload ||= changed.length > 0;
  } catch {
    return failed("unit");
  }
  if (reload && !(await systemctl(command, "daemon-reload")))
    return failed("reload");
  // `enable` makes systemd read the units again, so one that a cut-off command
  // wrote and did not reload counts from here too (measured on systemd 255).
  if (!(await systemctl(command, "enable", ...browserUnits)))
    return failed("enable");
  for (const unit of [browserUnit, browserViewUnit] as const)
    if (
      changed.includes(unit) &&
      !(await systemctl(command, "try-restart", unit))
    )
      return failed("start");
  if (!(await systemctl(command, "start", ...browserUnits)))
    return failed("start");
  return Object.freeze({ state: "enabled" });
}

/** The build this Environment's browser unit runs. */
export async function environmentBrowserBuild(
  env: Readonly<Record<string, string | undefined>>,
  read = (path: string) => readFile(path, "utf8"),
): Promise<BrowserBuild> {
  const directory = userUnitDirectory(env);
  const unit =
    directory === undefined
      ? ""
      : await read(join(directory, browserUnit)).catch(() => "");
  return browserBuildOf(unit) ?? "testing";
}

/** The Lazurio extension a build should run: its id in that browser and the
 * version Lazurio wrote next to the profile; null when that cannot be read. */
export async function environmentExtension(
  home: string,
  build: BrowserBuild,
): Promise<Readonly<{ id: string; version: string | null }>> {
  if (build === "chrome")
    return Object.freeze({
      id: packagedExtensionId,
      version: await writtenPackageVersion(home),
    });
  const directory = browserExtensionDirectory(home);
  return Object.freeze({
    id: browserExtensionIdOf(await realpath(directory).catch(() => directory)),
    version: await writtenExtensionVersion(home),
  });
}

/** Writes a small text file, and its directory, when its text differs;
 * whether it wrote. */
async function writeWhenDifferent(
  path: string,
  text: string,
): Promise<boolean> {
  const existing = await readFile(path, "utf8").catch(() => undefined);
  if (existing === text) return false;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeDurableFile(dirname(path), basename(path), Buffer.from(text));
  return true;
}

/** Like the entry units (F29): on a supervised base, for the declared
 * operator of a handover; undefined where there is nothing to converge (not
 * Linux, no user manager, no supervised Launchpad unit of this base). The
 * handover's `entry.browser` is asked only when the rest holds. */
export async function convergeEnvironmentBrowser(
  input: Readonly<{
    base: string;
    platform: string;
    env: Readonly<Record<string, string | undefined>>;
    run: ProcessRunner;
    hosted: () => Promise<boolean>;
    entry: () => Promise<BrowserEntry | undefined>;
    /** The hosted operator Folder's language (F39's addendum of
     * 2026-12-04). */
    locale?: () => Promise<BrowserLocale | null>;
  }>,
): Promise<EnvironmentBrowser | undefined> {
  const directory = userUnitDirectory(input.env);
  if (input.platform !== "linux" || directory === undefined) return undefined;
  const service = await detectServiceControl(input);
  if (service === null) return undefined;
  const hosted = await input.hosted().catch(() => false);
  return installEnvironmentBrowser({
    directory,
    hosted,
    entry: hosted ? await input.entry().catch(() => undefined) : undefined,
    selector: layout(input.base).selector,
    run: input.run,
    env: input.env,
    locale: hosted
      ? ((await input.locale?.().catch(() => null)) ?? null)
      : null,
  });
}

/** Whether a view unit is the installer's for this base and entry: the
 * marker on its first line AND the exact `ExecStart=` line this base's
 * selector and the entry give, as `unitBelongsToBase` proves the Launchpad's.
 * Its other lines may come from another version of the installer. */
export function viewUnitBelongsToBase(
  unitText: string,
  entry: BrowserEntry,
  selector: string,
): boolean {
  if (!unitText.startsWith(unitMarker)) return false;
  try {
    return unitText.split("\n").includes(browserViewExecStart(entry, selector));
  } catch {
    // A port or origin no ExecStart can carry was never written by the
    // installer.
    return false;
  }
}

/** What `restartStaleBrowserView` found and did. */
export type BrowserViewRefresh =
  | "restarted"
  | "current"
  | "not-running"
  | "not-supervised"
  | "not-installed"
  | "foreign-unit"
  | "unknown"
  | "failed";

/** After an update the view keeps running the installation it started with.
 * Its unit runs this installation's stable selector, so the unit's text stays
 * the same and the update's convergence does not restart it; the old view
 * then serves until a reboot, without what the new version changed (its hub,
 * decision F47, #334). Every update restarts the supervised Launchpad, so the
 * Launchpad restarts the view when it starts, only where all of this holds
 * (Pablo's review of #336), and touches nothing otherwise:
 * - the base is supervised: its Launchpad unit is the installer's for this
 *   base (`detectServiceControl`);
 * - the view's unit is the installer's for this base and entry
 *   (`viewUnitBelongsToBase`), never a foreign unit of the same name;
 * - this process is the installed version, the one the selector names;
 * - the running view's executable differs from it, or its file was replaced.
 * A viewer reconnects; the browser and its tabs are untouched. */
export async function restartStaleBrowserView(
  input: Readonly<{
    base: string;
    platform: string;
    entry: BrowserEntry;
    run: ProcessRunner;
    env: Readonly<Record<string, string | undefined>>;
    /** This process's executable (`process.execPath`). */
    executable: string;
    readlink?: (path: string) => Promise<string>;
    realpath?: (path: string) => Promise<string>;
  }>,
): Promise<BrowserViewRefresh> {
  const directory = userUnitDirectory(input.env);
  if (input.platform !== "linux" || directory === undefined)
    return "not-supervised";
  if ((await detectServiceControl(input).catch(() => null)) === null)
    return "not-supervised";
  const selector = layout(input.base).selector;
  const unit = await readFile(join(directory, browserViewUnit), "utf8").catch(
    () => undefined,
  );
  if (unit === undefined) return "not-running";
  if (!viewUnitBelongsToBase(unit, input.entry, selector))
    return "foreign-unit";
  const resolve = input.realpath ?? realpath;
  let installed: string;
  let own: string;
  try {
    installed = await resolve(selector);
    own = await resolve(input.executable);
  } catch {
    return "unknown";
  }
  if (own !== installed) return "not-installed";
  const shown = await input
    .run(
      [
        "systemctl",
        "--user",
        "show",
        "--property=MainPID",
        "--value",
        browserViewUnit,
      ],
      serviceCommandTimeoutMs,
      serviceEnvironment(input.env),
    )
    .catch(() => null);
  if (shown === null || shown === "timeout" || shown.exitCode !== 0)
    return "unknown";
  const pid = Number.parseInt(shown.stdout.trim(), 10);
  if (!Number.isInteger(pid) || pid < 2) return "not-running";
  let running: string;
  try {
    running = await (input.readlink ?? readlink)(`/proc/${pid}/exe`);
  } catch {
    return "unknown";
  }
  if (!running.endsWith(" (deleted)") && running === installed)
    return "current";
  return (await systemctl(input, "try-restart", browserViewUnit))
    ? "restarted"
    : "failed";
}

// ---- Observation, for `lazurio doctor` --------------------------------------

/** How the Environment browser is, in doctor's terms: `ok`, `warn` with a
 * reason, or `skipped` with a reason. Never `fail`: an Environment works
 * without its browser, and the Machines preflight stops on any `fail`. */
export type EnvironmentBrowserObservation = Readonly<{
  outcome: "ok" | "warn" | "skipped";
  reason?: string;
  context?: Readonly<Record<string, string | number>>;
}>;

export const environmentBrowserReasons = [
  "browser-not-declared",
  "browser-unit-not-loaded",
  "browser-unit-failed",
  "browser-unit-inactive",
  "browser-not-answering",
  "browser-view-not-answering",
  "browser-holder-unreadable",
  "browser-policy-missing",
  "browser-policy-unreadable",
  "browser-policy-incomplete",
  "browser-outside-unit",
  "browser-restart-due",
  "browser-updates-missing",
  "browser-profile-copy-left",
] as const;

/** Where Chrome for Testing reads its managed policy on Linux (Machines
 * `default-browser.ts` BROWSER_POLICY_PATH): the policy that keeps the pages of
 * a person's Lazurio account out of the Environment browser (#504), which
 * Machines writes while the running browser maps the local entry. */
export const browserPolicyPath =
  "/etc/opt/chrome_for_testing/policies/managed/lazurio-environment-browser.json";

/** The same policy where the ordinary Chrome reads it. */
export const ordinaryChromePolicyPath =
  "/etc/opt/chrome/policies/managed/lazurio-environment-browser.json";

export const browserPolicyPathOf = (build: BrowserBuild) =>
  build === "chrome" ? ordinaryChromePolicyPath : browserPolicyPath;

/** The pages a policy for a browser that maps `base` to the local entry must
 * block (Machines `environmentBrowserPolicy`): the Lazurio account pages
 * (`lazurio.io`, another Environment, the sign-in service, the Dashboard),
 * this Environment's Launchpad, T3 Code, Lazurio MausBot and view, and the
 * sign-in of its bare host. Buddy's T3 is blocked only where it is routed,
 * so it is not asked for. */
export function requiredBrowserPolicyBlocks(base: string): string[] {
  return [
    "https://lazurio.io/",
    "https://launchpad.another-environment.lazurio.io/",
    "https://auth.lazurio.ai/",
    "https://dashboard.lazurio.ai/",
    `https://launchpad.${base}/`,
    `https://t3code.${base}/`,
    `https://mausbot.${base}/`,
    `https://browser.${base}/`,
    `https://${base}/oauth2/sign_in`,
  ];
}

/** A filter of URLBlocklist or URLAllowlist as Chrome reads it,
 * `[scheme://][.]host[:port][/path]` or `*`; null for one with a query or
 * anything else this reader does not take. */
type UrlFilter = Readonly<{
  scheme: string | null;
  host: string;
  subdomains: boolean;
  port: string | null;
  path: string;
}>;
function urlFilter(text: string): UrlFilter | null {
  if (text === "*")
    return { scheme: null, host: "", subdomains: true, port: null, path: "" };
  const written =
    /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\.?)([^/:?@#\s]+)(?::(\d{1,5}))?(\/[^?@#\s]*)?$/i.exec(
      text,
    );
  if (written === null) return null;
  return {
    scheme: written[1]?.toLowerCase() ?? null,
    host: (written[3] ?? "").toLowerCase().replace(/\.+$/, ""),
    subdomains: written[2] !== ".",
    port: written[4] ?? null,
    path: written[5] ?? "",
  };
}
function filterMatches(filter: UrlFilter, url: URL): boolean {
  const scheme = url.protocol.slice(0, -1);
  const port = url.port || (scheme === "https" ? "443" : "80");
  const host = url.hostname.replace(/\.+$/, "");
  return (
    (filter.scheme === null || filter.scheme === scheme) &&
    (filter.port === null || filter.port === port) &&
    (filter.host === "" ||
      host === filter.host ||
      (filter.subdomains && host.endsWith(`.${filter.host}`))) &&
    url.pathname.startsWith(filter.path)
  );
}
/** Whether `a` takes precedence over `b`, as Chrome decides between the
 * filters that match one URL (components/url_matcher `url_util.cc`,
 * `FilterTakesPrecedence`): an exact host before one with its subdomains,
 * then the longer host, then the longer path; on a tie the allowlist. */
function takesPrecedence(
  a: UrlFilter & { allow: boolean },
  b: UrlFilter & { allow: boolean },
): boolean {
  if (a.subdomains !== b.subdomains) return !a.subdomains;
  if (a.host.length !== b.host.length) return a.host.length > b.host.length;
  if (a.path.length !== b.path.length) return a.path.length > b.path.length;
  return a.allow && !b.allow;
}

/** Whether a policy must block `url` for a browser that maps `base`
 * (Machines `environmentBrowserPolicy`): any page of the sign-in service and
 * the Dashboard; under `lazurio.io` any page but the Environment's own names,
 * and of those its Launchpad, T3 Code, Lazurio MausBot and view, and its bare
 * host's `/oauth2`. Buddy's T3 is blocked only where it is routed. */
function mustBlock(url: URL, base: string): boolean {
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  const under = (domain: string) =>
    host === domain || host.endsWith(`.${domain}`);
  if (under("auth.lazurio.ai") || under("dashboard.lazurio.ai")) return true;
  if (!under("lazurio.io")) return false;
  if (host === base) return url.pathname.startsWith("/oauth2");
  if (!host.endsWith(`.${base}`)) return true;
  const label =
    host
      .slice(0, -(base.length + 1))
      .split(".")
      .pop() ?? "";
  return ["launchpad", "t3code", "mausbot", "browser"].includes(label);
}

/** An allow rule for a colleague's application origin that Auth handed to
 * the Environment's agents (Machines `browser-policy.py`): an exact host of
 * `<module>.<Environment>.<zone>.lazurio.io` or longer, never under this
 * Environment's own names and with no session label anywhere in it, and that
 * host's whole `/oauth2` blocked beside it on every scheme and port. It is
 * granted on purpose and ends with the agent's session, so it is no gap.
 * Anything short of that is checked as any allow rule (Pablo's review of
 * #1262). */
function grantedAgentOrigin(
  filter: UrlFilter,
  blocked: readonly UrlFilter[],
  base: string,
): boolean {
  const labels = filter.host.split(".");
  return (
    !filter.subdomains &&
    filter.scheme === null &&
    filter.port === null &&
    filter.path === "" &&
    filter.host.endsWith(".lazurio.io") &&
    labels.length >= 5 &&
    filter.host !== base &&
    !filter.host.endsWith(`.${base}`) &&
    !labels.some((label) =>
      ["launchpad", "t3code", "mausbot", "browser", "buddy"].includes(label),
    ) &&
    blocked.some(
      (block) =>
        !block.subdomains &&
        block.host === filter.host &&
        block.path === "/oauth2" &&
        block.scheme === null &&
        block.port === null,
    )
  );
}

/** How a policy's text holds up for a browser that maps `base` (F39's
 * addendum of 2026-11-25, Machines#1589): `missing` without a file,
 * `unreadable` for a text that is no policy (no JSON, no object, no
 * URLBlocklist of texts, an URLAllowlist that is no list of texts), else the
 * pages it must block (`mustBlock`) that it lets through, none when it blocks
 * them all. Chrome decides each page by its most specific filter
 * (`takesPrecedence`), so a block is checked where it could lose: at every
 * required page (`requiredBrowserPolicyBlocks`) and at the most general page
 * of every allow rule, which catches an allow rule for a path or a subdomain
 * inside a blocked range (Pablo's review of #1262). An allow rule this reader
 * does not take counts as letting every page through, so doctor never calls a
 * policy complete it cannot read. */
export function browserPolicyGaps(
  text: string | null,
  base: string,
): "missing" | "unreadable" | readonly string[] {
  if (text === null) return "missing";
  let policy: unknown;
  try {
    policy = JSON.parse(text);
  } catch {
    return "unreadable";
  }
  if (typeof policy !== "object" || policy === null || Array.isArray(policy))
    return "unreadable";
  const { URLBlocklist: blockedTexts, URLAllowlist: allowedTexts = [] } =
    policy as { URLBlocklist?: unknown; URLAllowlist?: unknown };
  const texts = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === "string");
  if (!texts(blockedTexts) || !texts(allowedTexts)) return "unreadable";
  // An allow rule this reader does not take may let any page through.
  if (allowedTexts.some((entry) => urlFilter(entry) === null))
    return requiredBrowserPolicyBlocks(base);
  const read = (entries: string[], allow: boolean) =>
    entries.flatMap((entry) => {
      const filter = urlFilter(entry);
      return filter === null ? [] : [{ ...filter, allow }];
    });
  const blocks = read(blockedTexts, false);
  const allows = read(allowedTexts, true).filter(
    (filter) => !grantedAgentOrigin(filter, blocks, base),
  );
  const filters = [...blocks, ...allows];
  const blocked = (url: URL) => {
    let winner: (UrlFilter & { allow: boolean }) | null = null;
    for (const filter of filters)
      if (
        filterMatches(filter, url) &&
        (winner === null || takesPrecedence(filter, winner))
      )
        winner = filter;
    return winner !== null && !winner.allow;
  };
  const gaps = requiredBrowserPolicyBlocks(base).filter(
    (page) => !blocked(new URL(page)),
  );
  for (const allow of allows) {
    if (allow.host === "") continue;
    const scheme = allow.scheme ?? "https";
    if (scheme !== "http" && scheme !== "https") continue;
    let url: URL;
    try {
      url = new URL(
        `${scheme}://${allow.host}${allow.port === null ? "" : `:${allow.port}`}${allow.path === "" ? "/" : allow.path}`,
      );
    } catch {
      continue;
    }
    if (mustBlock(url, base) && !blocked(url) && !gaps.includes(url.href))
      gaps.push(url.href);
  }
  return gaps;
}

/** The resolver rule's argument anywhere in a command line, after its start,
 * a space or a NUL. Chrome rewrites its main process's command line in
 * `/proc` into one text, its arguments joined by spaces (measured with Chrome
 * for Testing 156, 2026-11-25), so the argument is no element
 * of a NUL-separated list there, and the rule holds spaces of its own. */
const resolverRuleArgument =
  /(?:^|[\s\0])--host-resolver-rules=MAP \*\.([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?) 127\.0\.0\.1:\d{1,5},/;

/** The version in DevTools' `Browser` ("Chrome/159.0.8154.112"), or null. */
export const browserVersionOf = (browser: unknown): string | null =>
  (typeof browser === "string"
    ? /^Chrome\/(\d+(?:\.\d+){3})$/.exec(browser)?.[1]
    : undefined) ?? null;

/** The running Environment browser's main process, or null where the manager
 * names none. */
export async function browserMainPid(
  run: ProcessRunner,
  env: Readonly<Record<string, string | undefined>>,
): Promise<number | null> {
  const shown = await run(
    [
      "systemctl",
      "--user",
      "show",
      "--property=MainPID",
      "--value",
      browserUnit,
    ],
    serviceCommandTimeoutMs,
    serviceEnvironment(env),
  ).catch(() => null);
  if (shown === null || shown === "timeout" || shown.exitCode !== 0)
    return null;
  const pid = Number.parseInt(shown.stdout.trim(), 10);
  return Number.isInteger(pid) &&
    pid >= 2 &&
    String(pid) === shown.stdout.trim()
    ? pid
    : null;
}

const probeTimeoutMs = 3_000;

/** A running build older than this many days goes without security fixes for
 * too long: Chrome brings a new version about every two weeks and fixes in
 * between (#978). The browser gets a new one at its next start. */
const oldBuildDays = 35;
/** A copy of the profile that outlived its days (`profileCopyDays`) by as many
 * again was forgotten: `install` and `update` remove it. */
const forgottenCopyDays = 2 * profileCopyDays;

/** Read-only: `systemctl --user show` of the three units, whether the
 * browser's DevTools and the view answer on loopback, then whether every
 * holder file can be read (root decision 0191 point 32). Skipped where the
 * browser cannot be: no user manager, an unsupervised installation, not a
 * hosted Machine, a handover without `entry.browser`. Never starts,
 * restarts or asks agent-browser anything (its own `doctor` cleans files). */
export async function observeEnvironmentBrowser(
  input: Readonly<{
    platform: string;
    env: Readonly<Record<string, string | undefined>>;
    supervised: boolean;
    hosted: () => Promise<boolean>;
    entry: BrowserEntry | undefined;
    run: ProcessRunner;
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    /** Reads a file as text: the browser's unit, its arguments in `/proc`
     * and its managed policy (`browserPolicyPathOf`); tests give their own. */
    read?: (path: string) => Promise<string>;
    /** When a file was last changed, in milliseconds: the running program's,
     * also after an update replaced it, is the day it was built. */
    modified?: (path: string) => Promise<number>;
    now?: number;
  }>,
): Promise<EnvironmentBrowserObservation> {
  const skipped = (reason: string) =>
    Object.freeze({ outcome: "skipped" as const, reason });
  const warn = (reason: string, context?: Record<string, string | number>) =>
    Object.freeze({
      outcome: "warn" as const,
      reason,
      ...(context === undefined ? {} : { context: Object.freeze(context) }),
    });
  if (input.platform !== "linux" || !input.env.XDG_RUNTIME_DIR)
    return skipped("no-user-manager");
  if (!input.supervised) return skipped("not-supervised");
  if (!(await input.hosted().catch(() => false))) return skipped("not-hosted");
  if (input.entry === undefined) return skipped("browser-not-declared");
  for (const unit of browserUnits) {
    const shown = await input
      .run(
        [
          "systemctl",
          "--user",
          "show",
          "--property=LoadState,ActiveState",
          "--",
          unit,
        ],
        serviceCommandTimeoutMs,
        serviceEnvironment(input.env),
      )
      .catch(() => "timeout" as const);
    if (shown === "timeout" || shown.exitCode !== 0)
      return skipped("user-manager-unreachable");
    const properties = new Map<string, string>();
    for (const line of shown.stdout.split("\n")) {
      const split = line.indexOf("=");
      if (split > 0)
        properties.set(line.slice(0, split), line.slice(split + 1));
    }
    if (properties.get("LoadState") === "not-found")
      return warn("browser-unit-not-loaded", { unit });
    const active = properties.get("ActiveState");
    if (active === "failed") return warn("browser-unit-failed", { unit });
    if (active !== "active") return warn("browser-unit-inactive", { unit });
  }
  // An answer that is ok, the GitHub login it names and the browser's
  // version, if any.
  const answers = async (url: string) => {
    try {
      const response = await input.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(probeTimeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      const text = await response.text().catch(() => "");
      let answer: { github?: unknown; Browser?: unknown } | null = null;
      try {
        answer = JSON.parse(text);
      } catch {}
      return {
        github: isGithubLogin(answer?.github) ? answer.github : null,
        version: browserVersionOf(answer?.Browser),
      };
    } catch {
      return null;
    }
  };
  const browser = await answers(
    `http://127.0.0.1:${browserCdpPort}/json/version`,
  );
  if (browser === null) return warn("browser-not-answering");
  const view = await answers(
    `http://127.0.0.1:${input.entry.listenPort}/.lazurio/health`,
  );
  if (view === null) return warn("browser-view-not-answering");
  // F39's addendum of 2026-11-25 (Machines#1589): a browser that maps the
  // local entry relies on the policy to keep the sign-in, the Dashboard and
  // every other Environment out of it, and to hand a blocked page off. One
  // that runs without the policy, or with one that misses a filter, says so.
  const read = input.read ?? ((path: string) => readFile(path, "utf8"));
  const build = await environmentBrowserBuild(input.env, read);
  const policyPath = browserPolicyPathOf(build);
  const pid = await browserMainPid(input.run, input.env);
  const ofBrowser = async (file: string) =>
    pid === null ? null : read(`/proc/${pid}/${file}`).catch(() => null);
  // The base the browser maps to the local entry (`browserResolverRule`), in
  // Chrome's own spelling or as NUL-separated arguments.
  const base =
    resolverRuleArgument.exec((await ofBrowser("cmdline")) ?? "")?.[1] ?? null;
  if (base !== null) {
    const policy = await read(policyPath).catch((error: unknown) =>
      (error as { code?: unknown }).code === "ENOENT" ? null : undefined,
    );
    const gaps =
      policy === undefined ? "unreadable" : browserPolicyGaps(policy, base);
    if (gaps === "missing")
      return warn("browser-policy-missing", { path: policyPath });
    if (gaps === "unreadable")
      return warn("browser-policy-unreadable", { path: policyPath });
    if (gaps.length > 0)
      return warn("browser-policy-incomplete", {
        path: policyPath,
        missing: gaps.join(", "),
      });
  }
  // Root decision 0191 point 32: the tabs such a file held at the hub's last
  // reading of it do not end until it can be read again, and a file the hub
  // has not read since the view started holds none. Doctor cannot tell which.
  const unreadable = await unreadableHolderFiles(input.env);
  if (unreadable.length > 0)
    return warn("browser-holder-unreadable", { files: unreadable.join(", ") });
  // The browser runs outside its unit, so its memory limit does not hold it
  // (`browserScopeDropIn`): it started before the drop-in was there, or its
  // Chrome found another way out.
  const group = await ofBrowser("cgroup");
  if (group !== null && !group.trimEnd().split("/").includes(browserUnit))
    return warn("browser-outside-unit", { unit: browserUnit });
  const now = input.now ?? Date.now();
  // The system updates the ordinary Chrome on disk, never the running one
  // (#978). Chrome for Testing is not asked: nothing here updates it, and
  // `lazurio browser build` replaces it.
  if (build === "chrome" && pid !== null) {
    const modified =
      input.modified ?? (async (path: string) => (await stat(path)).mtimeMs);
    const built = await modified(`/proc/${pid}/exe`).catch(() => null);
    const days =
      built === null ? 0 : Math.floor((now - built) / (24 * 3_600_000));
    if (built !== null && days > oldBuildDays) {
      const installed = await modified(ordinaryChrome).catch(() => built);
      return warn(
        installed > built ? "browser-restart-due" : "browser-updates-missing",
        {
          days,
          ...(browser.version === null ? {} : { toolVersion: browser.version }),
        },
      );
    }
  }
  const { HOME: home } = input.env;
  const forgotten =
    home === undefined
      ? undefined
      : (await profileCopies(home, now)).find(
          (copy) => copy.days >= forgottenCopyDays,
        );
  if (forgotten !== undefined)
    return warn("browser-profile-copy-left", { days: forgotten.days });
  // Whom the browser's kept github.com sign-in names (#504): signed in to
  // GitHub as this login, a public name. None in a public Environment,
  // whose view removes that sign-in.
  return view.github === null
    ? Object.freeze({ outcome: "ok" as const })
    : Object.freeze({
        outcome: "ok" as const,
        context: Object.freeze({ github: view.github }),
      });
}
