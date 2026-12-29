import { parseArgs } from "node:util";
import {
  type CliContext,
  type CommandOutput,
  hostedFolderLocale,
  hostedOperator,
  installBase,
} from "../update/cli";
import { layout } from "../update/layout";
import { runProcess } from "../update/self-check";
import { detectServiceControl } from "../update/service-control";
import { userUnitDirectory } from "../update/user-unit-directory";
import { type BuildHost, type BuildReport, browserBuild } from "./build";
import { browserCliExit } from "./contract/pure";
import { handoverBrowserEntry } from "./entry";
import { browserSocketUrl, connectCdp } from "./people/cdp";
import { packagedExtensionPolicyPath } from "./people/extension-package";
import { readViewPublic } from "./people/serve";
import { type BrowserBuild, browserBuilds, profileCopyDays } from "./profile";
import {
  browserCdpPort,
  browserPolicyPathOf,
  convergeBrowserUnits,
  observeEnvironmentBrowser,
  ordinaryChrome,
} from "./units";

/** `lazurio browser build`: which Chrome the Environment browser is, and its
 * change (`build.ts`). For Lazurio Machines in a maintenance window and for an
 * agent the Environment's user asked. */
export const browserBuildHelp = `browser build [chrome|testing] [--confirm] [--json]
  Which Chrome the Environment browser is: chrome, the ordinary Chrome of
  Google's Ubuntu package, which the system updates, or testing, the newest
  Chrome for Testing agent-browser installed, which nothing updates. Without a
  build it says what runs. With one it checks what the change needs and says
  how many open pages it closes; it changes nothing and exits 3. With
  --confirm it changes the build: the browser closes with every window, its
  whole profile is copied next to it (kept ${profileCopyDays} days), the other build starts
  over the profile, and within a minute and a half its checks must hold (it
  runs in its unit, has the Lazurio extension, blocks the pages of a Lazurio
  account and lost no lasting cookie). When one does not, the earlier browser
  and profile come back. Only in a maintenance window: people and agents lose
  their open pages. For the build that runs already the same command starts
  the newer version that waits on disk, without a copy. When none waits, it
  checks the browser, and only with --confirm starts it again when it is
  stopped or a check does not hold; that also ends a change that was cut off.
  An older Chrome never opens a profile that a newer one changed. --json
  prints {schema: "lazurio.browser-build.v1", build, version, target,
  targetVersion, outcome, reasons, pages}, outcome being current, unchanged,
  ready, refused, changed, updated, returned or failed. Exit status: 0
  current, unchanged, changed or updated, 3 ready, 10 no Environment browser
  here, 2 usage, 1 the others.`;

const synopsis = "browser build [chrome|testing] [--confirm] [--json]";

const names = {
  chrome: "the ordinary Chrome",
  testing: "Chrome for Testing",
} satisfies Record<BrowserBuild, string>;

const named = (build: BrowserBuild, version: string | null) =>
  version === null ? names[build] : `${names[build]} ${version}`;

const reasonText = (report: BuildReport, reason: string): string => {
  const target = report.target ?? report.build;
  switch (reason) {
    case "busy":
      return "Another command works with the Environment browser now. Try again when it ends.";
    case "browser-not-running":
      return "The Environment browser does not answer now; lazurio doctor says why.";
    case "chrome-missing":
      return `The ordinary Chrome is not installed (${ordinaryChrome}). Lazurio Machines installs it.`;
    case "testing-missing":
      return "No Chrome for Testing is installed. agent-browser install downloads it.";
    case "chrome-too-old":
      return `${named(target, report.targetVersion)} cannot read what Chrome for Testing stored; it takes 159 or later.`;
    case "older-than-profile":
      return `${named(target, report.targetVersion)} is older than the Chrome that last opened the profile. It would delete data and sign the Google accounts out. ${target === "testing" ? "agent-browser install downloads a newer one." : "Update the package first."}`;
    case "no-way-back":
      return `${names[report.build]} on disk could not open the profile again, so a change that does not pass its checks could not be taken back.`;
    case "pages-policy":
      return `The policy that blocks the pages of a Lazurio account is missing or incomplete (${browserPolicyPathOf(target)}). Lazurio Machines writes it.`;
    case "extension-policy":
      return `The policy that installs the Lazurio extension is missing or different (${packagedExtensionPolicyPath}). Lazurio Machines writes it.`;
    case "two-storages":
      return "The profile holds localStorage twice, in the old and in the new form, and the two builds would read different ones.";
    case "disk-space":
      return "There is not enough free space for a copy of the profile.";
    case "not-closed":
      return "The browser did not close in time, so nothing was copied or changed.";
    case "not-copied":
      return "The copy of the profile failed or differs, so nothing was changed.";
    case "not-started":
      return "The browser's units could not be written or started.";
    case "other-program":
      return `The running browser is not ${named(target, report.targetVersion)}.`;
    case "pages-not-blocked":
      return "The browser opened a page of a Lazurio account that its policy must block.";
    case "sign-ins-missing":
      return "Some of the cookies that keep people signed in were gone after the start.";
    case "not-brought-back":
      return `The earlier browser did not come back whole. The profile and its copy are in ~/.local/share/lazurio-browser; read systemctl --user status lazurio-browser.service and docs/environment-browser.md before the next step.`;
    default:
      return `lazurio doctor: ${reason}.`;
  }
};

function buildText(report: BuildReport): string {
  const now = `The Environment browser is ${named(report.build, report.version)}.`;
  const target = named(report.target ?? report.build, report.targetVersion);
  const pages =
    report.pages === 1 ? "1 open page" : `${report.pages ?? "all"} open pages`;
  const reasons = report.reasons.map((reason) => reasonText(report, reason));
  switch (report.outcome) {
    case "current":
      return now;
    case "unchanged":
      return `${now} Every check holds; nothing was changed.`;
    case "ready":
      return `${now}\nEverything is ready for ${target}. The change closes ${pages}. In a maintenance window run: lazurio browser build ${report.target} --confirm`;
    case "changed":
      return `${now} The change closed ${pages}. A copy of the earlier profile stays for ${profileCopyDays} days.`;
    case "updated":
      return `${now} The start of the newer version closed ${pages}.`;
    case "refused":
      return [`${now} Nothing was changed:`, ...reasons].join("\n");
    case "returned":
      return [`${now} It was not changed to ${target}:`, ...reasons].join("\n");
    case "failed":
      return [`${now} It needs attention:`, ...reasons].join("\n");
  }
}

export type BrowserBuildContext = CliContext &
  Readonly<{
    progress: (line: string) => void;
    /** Tests only: the browser behind the command. */
    host?: BuildHost | null;
  }>;

/** The browser of this installation's supervised Remote Environment, or null
 * where there is none. */
async function processHost(
  context: BrowserBuildContext,
): Promise<BuildHost | null> {
  const { env, platform } = context;
  const run = context.run ?? runProcess;
  const base = installBase(context, undefined);
  const directory = userUnitDirectory(env);
  const home = env.HOME;
  if (
    directory === undefined ||
    home === undefined ||
    (await detectServiceControl({ base, platform, env, run })) === null ||
    !(await hostedOperator(context)())
  )
    return null;
  const entry = await handoverBrowserEntry().catch(() => undefined);
  if (entry === undefined) return null;
  return {
    home,
    env,
    run,
    local: entry.local,
    converge: async (build) =>
      convergeBrowserUnits(
        {
          directory,
          entry,
          selector: layout(base).selector,
          run,
          env,
          locale: await hostedFolderLocale(context)(),
        },
        build,
      ),
    observe: () =>
      observeEnvironmentBrowser({
        platform,
        env,
        supervised: true,
        hosted: async () => true,
        entry,
        run,
        fetch: (url, init) => fetch(url, init),
      }),
    connect: async () => connectCdp(await browserSocketUrl(browserCdpPort)),
    isPublic: () => readViewPublic(),
    progress: context.progress,
  };
}

/** A hang-up, an interruption or a request to end does not stop a change half
 * way: it takes minutes at most and always ends with a running browser. */
const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;

export async function runBrowserBuildCommand(
  args: readonly string[],
  context: BrowserBuildContext,
): Promise<CommandOutput> {
  let target: BrowserBuild | null;
  let values: { confirm?: boolean; json?: boolean };
  try {
    const parsed = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: { confirm: { type: "boolean" }, json: { type: "boolean" } },
    });
    values = parsed.values;
    const [given, ...more] = parsed.positionals;
    target = browserBuilds.find((build) => build === given) ?? null;
    if (
      more.length > 0 ||
      (given === undefined ? values.confirm !== undefined : target === null)
    )
      throw new Error("usage");
  } catch {
    return Object.freeze({
      code: browserCliExit.usage,
      stderr: `Usage: ${synopsis}`,
    });
  }
  const host =
    context.host === undefined
      ? await processHost(context).catch(() => null)
      : context.host;
  if (host === null)
    return Object.freeze({
      code: browserCliExit.noBrowser,
      stderr:
        "This Environment has no Environment browser that this Lazurio runs.",
    });
  const keep = () => {};
  for (const signal of signals) process.on(signal, keep);
  let report: BuildReport;
  try {
    report = await browserBuild(target, values.confirm === true, host);
  } finally {
    for (const signal of signals) process.off(signal, keep);
  }
  const done = ["current", "unchanged", "changed", "updated"].includes(
    report.outcome,
  );
  const code = done
    ? browserCliExit.done
    : report.outcome === "ready"
      ? browserCliExit.confirm
      : browserCliExit.failure;
  const said = buildText(report);
  return Object.freeze({
    code,
    ...(values.json === true
      ? {
          stdout: JSON.stringify({
            schema: "lazurio.browser-build.v1",
            ...report,
          }),
          ...(done ? {} : { stderr: said }),
        }
      : done || report.outcome === "ready"
        ? { stdout: said }
        : { stderr: said }),
  });
}
