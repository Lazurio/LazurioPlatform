import { afterEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type BrowserEntry,
  browserUnit,
  convergeEnvironmentBrowser,
  renderBrowserUnits,
} from "../src/browser/units";
import { renderLaunchpadUnit } from "../src/update/install";
import { ensureLayout, layout, swapSelector } from "../src/update/layout";
import type { ProcessResult } from "../src/update/self-check";
import { launchpadUnit, unitMarker } from "../src/update/service-control";
import {
  convergeAfterUpdater,
  runningUpdater,
} from "../src/update/units-after-update";

// `lazurio update` writes the units after the switch, but as the version being
// replaced (#1446). The Launchpad it restarts is the new version and writes
// its own once that process has ended.

const entry: BrowserEntry = Object.freeze({
  origin: "https://browser.vm.example.lazurio.io",
  listenPort: 4848,
});
const version = "0.1.43";
const older = `${unitMarker}\n# as the older version writes it\n`;
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

async function world(active = version) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "units-after-")));
  cleanup.push(() => rm(home, { recursive: true, force: true }));
  const base = join(home, ".local", "share", "lazurio");
  await ensureLayout(base);
  await mkdir(join(layout(base).versions, active), { recursive: true });
  await writeFile(join(layout(base).versions, active, "lazurio"), "");
  await swapSelector(base, active);
  const directory = join(home, ".config", "systemd", "user");
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, launchpadUnit),
    renderLaunchpadUnit(base, join(home, "Lazurio")),
  );
  const unit = join(directory, browserUnit);
  await writeFile(unit, older);
  const commands: string[][] = [];
  const run = async (command: readonly string[]): Promise<ProcessResult> => {
    commands.push([...command]);
    return { exitCode: 0, stdout: "" };
  };
  const healthy = join(home, "healthy");
  /** The older process, once it holds the update lock. */
  const start = async (command = "update") => {
    const child = Bun.spawn(
      [
        process.execPath,
        new URL("./fixtures/update-older-updater.ts", import.meta.url).pathname,
        command,
        base,
        healthy,
        unit,
        older,
      ],
      { stdout: "pipe", stderr: "inherit" },
    );
    cleanup.push(() => child.kill("SIGKILL"));
    const reader = child.stdout.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      "locked\n",
    );
    return child;
  };
  return {
    base,
    version,
    unit,
    start,
    answer: () => writeFile(healthy, ""),
    restarts: () =>
      commands.filter(
        (command) =>
          command.includes("try-restart") && command.includes(browserUnit),
      ).length,
    units: {
      browserUnits: () =>
        convergeEnvironmentBrowser({
          base,
          platform: "linux",
          env: { HOME: home },
          run,
          hosted: async () => true,
          entry: async () => entry,
        }),
    },
  };
}

test("an update by an older version ends with this version's browser unit and one restart", async () => {
  const w = await world();
  const child = await w.start();
  const updater = await runningUpdater(w);
  expect(updater?.pid).toBe(child.pid);
  if (updater === null) throw new Error("No updater");
  const converged = convergeAfterUpdater({ ...w, updater, pollMs: 10 });
  await Bun.sleep(50);
  // Nothing while the older process may still write.
  expect([await readFile(w.unit, "utf8"), w.restarts()]).toEqual([older, 0]);
  await w.answer();
  expect(await converged).toEqual({ environmentBrowser: { state: "enabled" } });
  expect(child.exitCode).toBe(0);
  expect(await readFile(w.unit, "utf8")).toBe(
    renderBrowserUnits(entry, layout(w.base).selector, "testing")[browserUnit],
  );
  expect(w.restarts()).toBe(1);
  // The next update finds nothing to do.
  await w.units.browserUnits();
  expect(w.restarts()).toBe(1);
});

test("a start without an update, under an install, or as a candidate's probe finds no updater", async () => {
  const idle = await world();
  expect(await runningUpdater(idle)).toBeNull();
  const installing = await world();
  await installing.start("install");
  expect(await runningUpdater(installing)).toBeNull();
  const probed = await world("0.1.42");
  await probed.start();
  expect(await runningUpdater(probed)).toBeNull();
});

test("an updater that does not end, a closing Launchpad and a newer version change nothing", async () => {
  const w = await world();
  await w.start();
  const updater = await runningUpdater(w);
  if (updater === null) throw new Error("No updater");
  const input = { ...w, updater, pollMs: 10 };
  expect(await convergeAfterUpdater({ ...input, deadlineMs: 50 })).toBeNull();
  expect(
    await convergeAfterUpdater({ ...input, closing: () => true }),
  ).toBeNull();
  await mkdir(join(layout(w.base).versions, "0.1.44"));
  await swapSelector(w.base, "0.1.44");
  await w.answer();
  expect(await convergeAfterUpdater(input)).toBeNull();
  expect([await readFile(w.unit, "utf8"), w.restarts()]).toEqual([older, 0]);
});
