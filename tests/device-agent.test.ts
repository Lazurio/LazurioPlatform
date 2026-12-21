import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { kitExamples, kitFilePath } from "../scripts/qualify/kit-commands";
import {
  type DeviceFolder,
  deviceSectionOf,
  filledKit,
  headingIndex,
  runDeviceCommand,
} from "../src/device/cli";
import {
  deviceAgentHeading,
  deviceAgentKit,
  deviceAgentKitRevision,
  lastReleaseWithoutDevice,
  loginPath,
} from "../src/folder/device-agent";
import { renderManual } from "../src/folder/manual";
import { presetProfile } from "../src/folder/presets";
import type { CliContext } from "../src/update/cli";
import { exitFailure, exitOk, exitUsage } from "../src/update/errors";
import { bindings } from "./fixtures/machine-bindings";

// LZD-0067: the agent on the user's own computer works in its Environment over
// SSH. One source renders its local AGENTS.md (the setup kit) and the section
// of manual/this-machine.md that a later release uses to update it; the
// Environment's `lazurio device` command shows that section to the computer.

const machineManual = (
  preset: "hosted-organization-personal" | "hosted-organization-team",
  locale: "cs" | "en",
  machine = preset === "hosted-organization-team"
    ? bindings.assignedTeam
    : bindings.assignedOperator,
) =>
  renderManual({
    preset,
    machine,
    profile: { ...presetProfile(preset, "linux"), locale },
  })["manual/this-machine.md"];

test("the work Environment the user reaches over SSH carries the section for the agent on their computer; a Team Environment does not", () => {
  for (const locale of ["cs", "en"] as const) {
    const work = machineManual("hosted-organization-personal", locale);
    const section = deviceSectionOf(work, locale);
    expect(section).not.toBeNull();
    expect(section?.startsWith(`${deviceAgentHeading[locale]}\n`)).toBe(true);
    // The section ends before the next chapter of the manual, and its own
    // parts nest one level down so they stay inside it.
    expect(
      section
        ?.split("\n")
        .slice(1)
        .some((l) => l.startsWith("## ")),
    ).toBe(false);
    expect(section).toContain("### 7.");
    expect(
      deviceSectionOf(
        machineManual("hosted-organization-team", locale),
        locale,
      ),
    ).toBeNull();
  }
});

test("the kit's local AGENTS.md carries the same rules as the manual section, with placeholders the setup fills in", () => {
  for (const locale of ["cs", "en"] as const) {
    const kit = deviceAgentKit(locale);
    const agents = kit["AGENTS.md"];
    expect(agents.split("\n")[0]).toBe(
      `<!-- lazurio-pripojeni revize ${deviceAgentKitRevision} -->`,
    );
    expect(agents).toContain("`ALIAS`");
    expect(agents).toContain("`KOREN`");
    expect(kit["ZACNETE.md"].split("\n")[0]).toBe(agents.split("\n")[0]);
    const section = deviceSectionOf(
      machineManual("hosted-organization-personal", locale),
      locale,
    ) as string;
    // Every rule of the section is in the kit, lifted one heading level.
    const rules = section
      .split("\n")
      .slice(3)
      .map((line) => line.replace(/^### /, "## "));
    for (const line of rules) expect(agents).toContain(line);
    expect(agents).not.toMatch(/^### /m);
  }
});

test("every command the kit runs over SSH works without the device command and nests no double quote, so it runs the same from zsh and PowerShell", () => {
  const agents = deviceAgentKit("cs")["AGENTS.md"];
  const commands = agents
    .split("\n")
    .filter((line) => line.startsWith("ssh -n ALIAS "));
  expect(commands.length).toBeGreaterThan(5);
  for (const command of commands) expect(command.split('"').length - 1).toBe(2);
  const device = commands.filter((c) => c.includes("lazurio device "));
  expect(device.length).toBeGreaterThanOrEqual(4);
  // Only a Lazurio without `device` takes the plain path; any failure of a
  // Lazurio that has it reaches the agent unhidden (review of #1411).
  for (const command of device) {
    expect(command).toMatch(
      /^ssh -n ALIAS "\. ~\/\.profile >\/dev\/null 2>&1; if lazurio device version >\/dev\/null 2>&1; then lazurio device [a-z0-9 ]+; elif lazurio --version 2>\/dev\/null \| grep -qE '[^']+'; then [^"]+; else echo '[^']+' >&2; exit 69; fi"$/,
    );
    expect(command).not.toContain("||");
  }
});

const folder = (machine: string): DeviceFolder => ({
  root: "/home/example/Lazurio",
  locale: "cs",
  agents: "# Lazurio\n\n## Tón\ntext\n## Hranice\nřádek\n",
  machine,
});
const context = (f: DeviceFolder) =>
  ({
    identity: { version: "0.1.36-test" },
    platform: "linux",
    env: {},
    executable: "lazurio",
    folder: async () => f,
  }) as unknown as CliContext & { folder: () => Promise<DeviceFolder> };

test("lazurio device context shows the root, the digests, the newer instructions and the index; resume only the digests", async () => {
  const manual = machineManual("hosted-organization-personal", "cs");
  const withSection = await runDeviceCommand(
    ["context"],
    context(folder(manual)),
  );
  expect(withSection.code).toBe(exitOk);
  expect(withSection.stdout).toContain("Kořen Lazuria: /home/example/Lazurio");
  expect(withSection.stdout).toContain("AGENTS.md: SHA-256 ");
  expect(withSection.stdout).toContain(deviceAgentHeading.cs);
  expect(withSection.stdout).toContain("3:## Tón");
  const without = await runDeviceCommand(["context"], context(folder("")));
  expect(without.stdout).toContain(
    "Pokyny pro agenta na počítači: v tomto Prostředí nejsou, platí místní AGENTS.md",
  );
  expect(without.stdout).not.toContain(deviceAgentHeading.cs);
  const resume = await runDeviceCommand(["resume"], context(folder(manual)));
  expect(resume.stdout).toMatch(
    /Pokyny pro agenta na počítači: SHA-256 [0-9a-f]{64}/,
  );
  expect(resume.stdout).not.toContain("### 1.");
  // A new release that changes the section changes its digest.
  const changed = await runDeviceCommand(
    ["resume"],
    context(folder(manual.replace("### 7.", "### 7. (nové)"))),
  );
  expect(changed.stdout).not.toBe(resume.stdout);
});

test("lazurio device read pages AGENTS.md and marks its end; kit fills in the root", async () => {
  const f = folder("");
  const first = await runDeviceCommand(["read", "1", "3"], context(f));
  expect(first.stdout).toBe("# Lazurio\n\n## Tón\n[3/6]\n");
  const rest = await runDeviceCommand(["read", "4", "150"], context(f));
  expect(rest.stdout).toBe("text\n## Hranice\nřádek\n[KONEC AGENTS.md]\n");
  const kit = await runDeviceCommand(["kit"], context(f));
  expect(kit.stdout).toContain("`/home/example/Lazurio`");
  expect(kit.stdout).toContain("`ALIAS`");
  expect(kit.stdout).not.toContain("`KOREN`");
});

test("lazurio device refuses what it does not know and says when the Folder cannot be read", async () => {
  const f = folder("");
  for (const args of [
    [],
    ["context", "x"],
    ["read", "5", "2"],
    ["read", "1", "500"],
    ["read", "0", "3"],
    ["read", "1;id", "3"],
    ["write"],
  ])
    expect((await runDeviceCommand(args, context(f))).code).toBe(exitUsage);
  // A Folder whose AGENTS.md or manual cannot be read fails every reading
  // subcommand, so the agent stops instead of using its old local copy.
  for (const sub of [["context"], ["resume"], ["read", "1", "3"], ["kit"]]) {
    const broken = await runDeviceCommand(sub, {
      ...context(f),
      folder: async () => {
        throw new Error("missing");
      },
    });
    expect(broken.code).toBe(exitFailure);
    expect(broken.stdout).toBeUndefined();
    expect(broken.stderr).toContain("Stop dependent work");
  }
  expect((await runDeviceCommand(["version"], context(f))).stdout).toBe(
    `Lazurio 0.1.36-test; device kit revision ${deviceAgentKitRevision}\n`,
  );
});

test("a repeated setup can offer to refresh the kit of 0.1.36-rc.1", () => {
  // Revision 1 (0.1.36-rc.1) ran lazurio without ~/.profile; setup replaces a
  // local AGENTS.md only when the kit's revision is higher (review of #1414).
  expect(deviceAgentKitRevision).toBeGreaterThanOrEqual(2);
  const setup = deviceAgentKit("cs")["ZACNETE.md"];
  expect(setup).toContain(
    "jen když má sada vyšší číslo v řádku `lazurio-pripojeni revize`",
  );
  expect(setup).toContain("Nech v ní všechno, co tam je.");
});

test("the index lists every heading with its line", () => {
  expect(headingIndex("# A\ntext\n## B\n#nope\n### C\n")).toBe(
    "1:# A\n3:## B\n5:### C",
  );
});

test("the real Folder reader fails when manual/this-machine.md is missing, and reads a Folder that has both files", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "lazurio-device-"));
  try {
    await writeFile(join(root, "AGENTS.md"), "# Lazurio\n");
    const ctx = {
      identity: { version: "0.1.36-test" },
      platform: "linux",
      env: {},
      executable: "lazurio",
      hostedFolder: async () => root,
    } as unknown as CliContext;
    for (const sub of ["context", "resume"]) {
      const missing = await runDeviceCommand([sub], ctx);
      expect(missing.code).toBe(exitFailure);
    }
    await mkdir(join(root, "manual"));
    await writeFile(join(root, "manual", "this-machine.md"), "# Toto\n");
    const ok = await runDeviceCommand(["resume"], ctx);
    expect(ok.code).toBe(exitOk);
    expect(ok.stdout).toContain("AGENTS.md: SHA-256 ");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// The kit's commands run in the Environment's shell. Each case puts a fake
// `lazurio` first on PATH and runs the exact line the computer sends.
const cliCases = {
  // A release with `device`: its answer, whatever the Folder says.
  current: `case "$*" in "device version") echo ok;; "device "*) echo "[lazurio device $2]";; *) echo "lazurio 0.1.36 (commit x)";; esac`,
  // A verified older release: no `device`, `--version` names 0.1.34.
  older: `case "$*" in "--version") echo "lazurio 0.1.34 (commit c085840)";; *) echo "Folder operation failed." >&2; exit 1;; esac`,
  olderCandidate: `case "$*" in "--version") echo "lazurio 0.1.35-rc.6 (commit 48218c1)";; *) echo "Folder operation failed." >&2; exit 1;; esac`,
  // A newer release whose `device` fails: never the old local copy.
  newerFailing: `case "$*" in "--version") echo "lazurio 0.1.36 (commit x)";; *) echo "boom" >&2; exit 1;; esac`,
  // A CLI that does not start at all.
  broken: "exit 126",
} as const;

type CliCase = keyof typeof cliCases | "missing";

// One directory for the whole test: AGENTS.md, the tools the lines name
// (symbolic links to the runner's own programs, wherever it keeps them;
// macOS has sha256sum in /sbin, or only shasum) and one directory with a
// fake `lazurio` per case. macOS checks every new executable on its first
// run, so the test makes few and reuses them for every line.
async function kitWorld(): Promise<
  Readonly<{
    run: (
      line: string,
      cli: CliCase,
    ) => Readonly<{ code: number; stdout: string; stderr: string }>;
    close: () => Promise<void>;
  }>
> {
  const { mkdtemp, mkdir, writeFile, chmod, rm, symlink } = await import(
    "node:fs/promises"
  );
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "lazurio-kit-"));
  await writeFile(join(dir, "AGENTS.md"), "# Lazurio\n## Tón\n");
  const tools = join(dir, "tools");
  await mkdir(tools);
  for (const tool of ["sha256sum", "wc", "grep", "sed", "cat"]) {
    const found = [
      Bun.which(tool),
      ...["/usr/bin", "/bin", "/usr/sbin", "/sbin"].map((d) => `${d}/${tool}`),
    ].find((path): path is string => path !== null && existsSync(path));
    const shasum = Bun.which("shasum") ?? "/usr/bin/shasum";
    if (found !== undefined) await symlink(found, join(tools, tool));
    else if (tool === "sha256sum" && existsSync(shasum)) {
      await writeFile(
        join(tools, tool),
        `#!/bin/bash\nexec ${shasum} -a 256 "$@"\n`,
      );
      await chmod(join(tools, tool), 0o755);
    } else throw new Error(`the test needs ${tool} on this runner`);
  }
  const clis = new Map<CliCase, string>();
  for (const cli of [...Object.keys(cliCases), "missing"] as CliCase[]) {
    const bin = join(dir, `cli-${cli}`);
    await mkdir(bin);
    if (cli !== "missing") {
      await writeFile(join(bin, "lazurio"), `#!/bin/bash\n${cliCases[cli]}\n`);
      await chmod(join(bin, "lazurio"), 0o755);
    }
    // As in a hosted Environment, lazurio is on PATH only after ~/.profile.
    await writeFile(join(bin, ".profile"), `PATH="${bin}:$PATH"\n`);
    clis.set(cli, bin);
  }
  return {
    run: (line, cli) => {
      const inner = line
        .replace(/^ssh -n ALIAS "/, "")
        .replace(/"$/, "")
        .replaceAll("KOREN", dir);
      const result = Bun.spawnSync(["/bin/bash", "-c", inner], {
        env: { PATH: tools, HOME: clis.get(cli) as string, LC_ALL: "C" },
      });
      return {
        code: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
      };
    },
    close: () => rm(dir, { recursive: true, force: true }),
  };
}

test("the kit takes the plain path only on a verified older release and stops on any other failure, at the start, on resume and when reading", async () => {
  const lines = deviceAgentKit("cs")
    ["AGENTS.md"].split("\n")
    .filter((line) => line.includes("if lazurio device version"));
  const start = lines.find((l) => l.includes("device context")) as string;
  const resume = lines.find((l) => l.includes("device resume")) as string;
  const read = lines.find((l) => l.includes("device read 1 150")) as string;
  const world = await kitWorld();
  try {
    for (const line of [start, resume, read]) {
      const current = world.run(line, "current");
      // The stderr is in the comparison so that a failure says why.
      expect([current.code, current.stderr]).toEqual([0, ""]);
      expect(current.stdout).toStartWith("[lazurio device ");
      for (const older of ["older", "olderCandidate"] as const) {
        const plain = world.run(line, older);
        expect([plain.code, plain.stderr]).toEqual([0, ""]);
        expect(plain.stdout).toContain("# Lazurio");
      }
      for (const failing of ["newerFailing", "broken", "missing"] as const) {
        const stopped = world.run(line, failing);
        expect(stopped.code).toBe(69);
        expect(stopped.stdout).toBe("");
        expect(stopped.stderr).toContain("stop and report this error");
      }
    }
  } finally {
    await world.close();
  }
  expect(lastReleaseWithoutDevice).toBe("0.1.35");
});

test("every remote line of the kit reads ~/.profile first, since SSH runs no login shell and a hosted Environment puts ~/.local/bin on PATH only there", () => {
  const agents = deviceAgentKit("cs")["AGENTS.md"];
  const oneLine = agents
    .split("\n")
    .filter(
      (line) =>
        line.startsWith("ssh -n ALIAS ") &&
        /lazurio|git |KOREN && /.test(line) &&
        !line.includes("mkdir -p") &&
        !line.includes("sha256sum '"),
    );
  expect(oneLine.length).toBeGreaterThanOrEqual(5);
  for (const line of oneLine)
    expect(line).toStartWith(`ssh -n ALIAS "${loginPath} `);
  expect(agents).toContain("ssh ALIAS 'bash -lse' <<'EOF'");
  expect(agents).toContain(`| ssh ALIAS "tr -d '\\r' | bash -lse"`);
  expect(agents).not.toMatch(/bash -se/);
  expect(loginPath).not.toContain("$");
});

// The computer copies the kit with scp instead of retyping it: Windows
// PowerShell cannot hold the kit in a here-string, which a line of the kit
// starting with '@ ends (AMDEN onboarding, 8. 12.).
test("lazurio device kit --alias fills the alias and the root, byte for byte as the rendered kit", async () => {
  const f = { ...folder(""), locale: "cs" as const };
  const out = await runDeviceCommand(
    ["kit", "--alias", "lazurio.org.example.workspace"],
    context(f),
  );
  expect(out.code).toBe(exitOk);
  expect(out.stdout).toBe(
    deviceAgentKit("cs")
      ["AGENTS.md"].replaceAll("KOREN", "/home/example/Lazurio")
      .replaceAll("ALIAS", "lazurio.org.example.workspace"),
  );
  expect(out.stdout).not.toMatch(/`(ALIAS|KOREN)`/);
  expect(out.stdout?.endsWith("\n") && !out.stdout.endsWith("\n\n")).toBe(true);
  expect(filledKit(f, null)).toContain("`ALIAS`");
  expect(filledKit(f, null)).not.toContain("`KOREN`");
});

test("J7 exercises the inline refresh with the SSH alias and checks the generated kit", async () => {
  const { mkdtemp, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const home = await mkdtemp(join(tmpdir(), "lazurio-j7-"));
  try {
    const f = folder("");
    const { commands, files } = kitExamples("lazurio-kit", f.root);
    expect(commands.map(({ name }) => name).sort()).toEqual([
      "lazurio device context",
      "lazurio device kit --alias lazurio-kit --file",
      "lazurio device read 1 150",
      "lazurio device read 151 300",
      "lazurio device resume",
      "lazurio integrations list --json",
    ]);
    for (const { line } of commands) {
      expect(line).toStartWith(`ssh -n lazurio-kit "${loginPath} `);
      expect(line).not.toMatch(/ALIAS|KOREN/);
    }
    const refresh = commands.find(({ name }) => name.includes("device kit"));
    expect(refresh?.line).toEndWith(
      'lazurio device kit --alias lazurio-kit --file"',
    );
    const args = refresh?.name.split(" ").slice(2) ?? [];
    for (const locale of ["cs", "en"] as const) {
      const result = await runDeviceCommand(args, {
        ...context({ ...f, locale }),
        env: { HOME: home },
      });
      expect(result.code).toBe(exitOk);
      const path = kitFilePath(result.stdout ?? "", home);
      if (!path) throw new Error("Missing kit path");
      const text = await readFile(path, "utf8");
      expect(text).toBe(filledKit({ ...f, locale }, "lazurio-kit"));
      expect(files).toContain(text);
      for (const invalid of [
        path,
        `${path}'\n`,
        `${path}\nextra\n`,
        `${path.replace("/k-", "/../k-")}\n`,
      ])
        expect(kitFilePath(invalid, home)).toBeNull();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("lazurio device kit --file writes each call's filled kit to a file of its own and prints only its path", async () => {
  const { mkdtemp, readFile, readdir, rm, stat, utimes, mkdir } = await import(
    "node:fs/promises"
  );
  const { tmpdir } = await import("node:os");
  const { dirname, join } = await import("node:path");
  const home = await mkdtemp(join(tmpdir(), "lazurio-kit-home-"));
  const base = join(home, ".local/share/lazurio/device-kit");
  const run = (alias: string) =>
    runDeviceCommand(["kit", "--file", "--alias", alias], {
      ...context(folder("")),
      env: { HOME: home },
    } as never);
  try {
    const f = folder("");
    const stale = join(base, "k-stale");
    await mkdir(stale, { recursive: true });
    await utimes(stale, new Date(0), new Date(0));
    // Two computers set up at once: the first runs ssh, the second writes its
    // kit before the first copies with scp. Each still copies its own alias.
    const first = await run("prvni");
    const second = await run("druhy");
    for (const out of [first, second]) {
      expect(out.code).toBe(exitOk);
      expect(out.stdout).toMatch(/^\/.+\/AGENTS\.md\n$/);
      expect(dirname(dirname(out.stdout?.trim() ?? ""))).toBe(base);
    }
    const one = first.stdout?.trim() ?? "";
    const two = second.stdout?.trim() ?? "";
    expect(one).not.toBe(two);
    expect(await readFile(one, "utf8")).toBe(filledKit(f, "prvni"));
    expect(await readFile(two, "utf8")).toBe(filledKit(f, "druhy"));
    expect((await stat(one)).mode & 0o777).toBe(0o600);
    expect((await stat(dirname(one))).mode & 0o777).toBe(0o700);
    expect(await readdir(base)).not.toContain("k-stale");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
  const failing = await runDeviceCommand(["kit", "--file"], {
    ...context(folder("")),
    writeKit: async () => {
      throw new Error("disk");
    },
  } as never);
  expect(failing.code).toBe(exitFailure);
  expect(failing.stdout).toBeUndefined();
});

test("lazurio device kit fills ALIAS and KOREN without rewriting a root or alias that contains them", () => {
  const f = { ...folder(""), root: "/home/ALIAS/KOREN-Lazurio" };
  const text = filledKit(f, "work");
  expect(text).toContain("`/home/ALIAS/KOREN-Lazurio`");
  expect(text).not.toContain("/home/work/");
  expect(text).toContain("ssh -n work ");
  expect(filledKit(f, null)).toContain("`/home/ALIAS/KOREN-Lazurio`");
});

test("the kit copies its AGENTS.md with scp only by the revision rule of a repeated setup", () => {
  for (const locale of ["cs", "en"] as const) {
    const start = deviceAgentKit(locale)["ZACNETE.md"];
    const copy =
      start.split("\n").find((line) => line.includes("--file")) ?? "";
    expect(copy).toContain("lazurio device version");
    expect(copy).toContain(
      locale === "cs"
        ? "Jen pro stejné spojení a nižší revizi"
        : "Only for the same connection and a lower revision",
    );
    expect(copy).toContain(
      locale === "cs"
        ? "Pro novou instalaci nebo schválenou obnovu"
        : "For a new installation or approved refresh",
    );
    expect(copy).toContain(
      locale === "cs" ? "<vypsaná cesta>" : "<printed path>",
    );
    expect(copy).not.toContain(".local/share/lazurio/device-kit/AGENTS.md");
  }
});

test("lazurio device kit refuses an alias that is not one SSH word and unknown or repeated options", async () => {
  const f = folder("");
  for (const args of [
    ["kit", "--alias"],
    ["kit", "--alias", "a b"],
    ["kit", "--alias", "A;rm"],
    ["kit", "--alias", "-x"],
    ["kit", "--file", "--file"],
    ["kit", "--alias", "a", "--alias", "b"],
    ["kit", "--stdout"],
  ])
    expect((await runDeviceCommand(args, context(f))).code).toBe(exitUsage);
});

test("the CLI prints lazurio device output exactly, without an extra trailing newline (#1419)", () => {
  const run = Bun.spawnSync(
    [process.execPath, "src/cli.ts", "device", "version"],
    {
      env: { ...process.env, LAZURIO_NO_UPDATE_NOTICE: "1" },
    },
  );
  const out = run.stdout.toString();
  expect(run.exitCode).toBe(0);
  expect(out).toMatch(/^Lazurio .+; device kit revision \d+\n$/);
});

test("the local project is the default only in an Environment whose manual serves the computer's agent", async () => {
  const { deviceAgentServed } = await import("../src/folder/manual");
  const { bindings } = await import("./fixtures/machine-bindings");
  expect(
    deviceAgentServed("hosted-organization-personal", bindings.organization),
  ).toBe(true);
  expect(deviceAgentServed("hosted-personal", bindings.personal)).toBe(true);
  expect(
    deviceAgentServed("hosted-organization-team", bindings.organization),
  ).toBe(false);
  expect(deviceAgentServed("hosted-organization-personal", null)).toBe(false);
  // The kit no longer names every Environment an assigned Work Environment.
  for (const locale of ["cs", "en"] as const) {
    const kit = deviceAgentKit(locale);
    expect(kit["AGENTS.md"]).not.toMatch(
      /přiděleném Pracovním|assigned Work Environment/,
    );
    expect(kit["ZACNETE.md"]).toContain(
      locale === "cs" ? "pak `-3`" : "then `-3`",
    );
  }
});

test("the kit runs ssh and scp outside ChatGPT Desktop's sandbox before the first command and reads a sandbox failure as such", () => {
  // The local AGENTS.md is all the agent has before its first ssh, so the
  // rule must be in the kit itself; the live rules from the Environment come
  // only over a working ssh (found on a Windows laptop, 2026-12-15).
  expect(deviceAgentKitRevision).toBeGreaterThanOrEqual(5);
  for (const locale of ["cs", "en"] as const) {
    const kit = deviceAgentKit(locale)["AGENTS.md"];
    const rule = kit.indexOf('`sandbox_permissions: "require_escalated"`');
    expect(rule).toBeGreaterThan(-1);
    expect(rule).toBeLessThan(kit.indexOf("ssh -n ALIAS"));
    // A lasting approval of the bare prefix would also let
    // `ssh -o ProxyCommand=…` run a local program outside the sandbox
    // (review of #1617), so every command is approved on its own.
    expect(kit).toContain("ssh -o ProxyCommand=…");
    expect(kit).not.toMatch(
      /navrhni předponu|schválení i pro další|propose the prefix|approve further/,
    );
    expect(kit).toContain(
      locale === "cs"
        ? "„Could not resolve hostname ALIAS“ se samotným aliasem"
        : "“Could not resolve hostname ALIAS” with the alias itself",
    );
    expect(kit).toContain(
      locale === "cs"
        ? "Bez něj pokračuj s jednotlivým schvalováním, pokud je povolené."
        : "Without it, continue with individual approvals where allowed.",
    );
  }
});

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  const device = context({
    ...folder(machineManual("hosted-organization-personal", locale)),
    locale,
  });

  test(`${locale}: setup, recovery and live rules keep sign-in on the user's trusted page`, async () => {
    const kit = await runDeviceCommand(["kit", "--alias", "example"], device);
    const live = await runDeviceCommand(["context"], device);
    const trusted = cs
      ? "na vlastní důvěryhodné stránce"
      : "on their own trusted page";
    const setup = deviceAgentKit(locale)["ZACNETE.md"];
    expect(setup.split("## 2. ")[0]).toContain(trusted);
    expect(setup.split("## 2. ")[1]?.split("## 3. ")[0]).toContain(trusted);
    for (const { stdout } of [kit, live]) {
      const recovery = stdout?.split("## 2. ")[1]?.split("## 3. ")[0] ?? "";
      const panel = stdout?.split("## 5. ")[1]?.split("## 6. ")[0] ?? "";
      expect(recovery).toContain(trusted);
      expect(recovery).not.toContain(
        cs ? "v panelu přihlásí" : "signs in there",
      );
      expect(panel).toContain(trusted);
      expect(panel).toContain(cs ? "mimo panel" : "outside the panel");
      expect(panel).toContain("lazurio integrations list --json");
      expect(stdout).not.toContain(
        cs
          ? "odpovídá pravému panelu"
          : "corresponds to the ChatGPT Desktop side panel",
      );
    }
  });

  test(`${locale}: GitHub reply warning and notification settings reach new and existing projects`, async () => {
    const kit = await runDeviceCommand(["kit", "--alias", "example"], device);
    const live = await runDeviceCommand(["context"], device);
    for (const { stdout } of [kit, live]) {
      expect(stdout).toContain(cs ? "jako komentář" : "as a comment");
      expect(stdout).toContain(cs ? "může ignorovat" : "can ignore");
      expect(stdout).toContain("https://github.com/settings/notifications");
      expect(stdout).toContain(
        cs
          ? "osobní údaje, podpisy ani obsah pošty"
          : "personal data, signatures or email content",
      );
    }
  });

  test(`${locale}: the local file alone covers SSH diagnosis, consent, escalation and return to live rules`, async () => {
    const { stdout } = await runDeviceCommand(
      ["kit", "--alias", "example"],
      device,
    );
    const recovery = stdout?.split("## 2. ")[1]?.split("## 3. ")[0] ?? "";
    expect(recovery).toContain("Could not resolve hostname example");
    expect(recovery).toContain("ssh -G example");
    expect(recovery).toContain("Connection timed out");
    expect(recovery).toContain("Tailscale");
    expect(recovery).toContain("Permission denied (publickey)");
    expect(recovery).toContain("IdentityFile");
    expect(recovery).toContain(
      cs ? "se souhlasem uživatele" : "with the user's approval",
    );
    expect(recovery).toContain(cs ? "přihlásí uživatel" : "user signs in");
    expect(recovery).toContain("Host key verification failed");
    expect(recovery).toContain("StrictHostKeyChecking");
    expect(recovery).toContain(cs ? "Admina Organizace" : "Organization Admin");
    expect(recovery).toContain("ssh -n example true");
    expect(recovery).toContain(cs ? "podle oddílu 1" : "following part 1");
  });

  test(`${locale}: live instructions tell older projects how to refresh the offline copy`, async () => {
    const { stdout } = await runDeviceCommand(["context"], device);
    expect(stdout).toContain(
      `lazurio-pripojeni revize ${deviceAgentKitRevision}`,
    );
    expect(stdout).toContain("lazurio device kit --alias ALIAS --file");
    expect(stdout).toContain(cs ? "nižší revizi" : "lower revision");
    expect(deviceAgentKitRevision).toBeGreaterThan(6);
  });
}

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  test(`${locale}: setup, offline kit and live context guard SSH and preserve edited projects`, async () => {
    const device = context({
      ...folder(machineManual("hosted-organization-personal", locale)),
      locale,
    });
    const kit = await runDeviceCommand(["kit", "--alias", "example"], device);
    const live = await runDeviceCommand(["context"], device);
    for (const text of [
      kit.stdout ?? "",
      live.stdout ?? "",
      deviceAgentKit(locale)["ZACNETE.md"],
    ]) {
      const mode = text.indexOf(
        cs
          ? "Vlevo nahoře v aplikaci ChatGPT přepněte na režim Codex."
          : "Switch to Codex at the top left of the ChatGPT app.",
      );
      expect(mode).toBeGreaterThan(-1);
      expect(text.indexOf("Tailscale")).toBeGreaterThan(mode);
      expect(text.indexOf(cs ? "Plný přístup" : "Full access")).toBeGreaterThan(
        text.indexOf("Tailscale"),
      );
      expect(text).toContain("sandbox_approval");
      expect(text).toContain("sha256sum");
      expect(text).toContain(
        cs ? "alias, kořen a přesnou revizi" : "alias, root and exact revision",
      );
      expect(text).toContain(cs ? "od prvního čtení" : "since the first read");
      expect(text).toContain(
        cs ? "Neznáš-li původní znění" : "If the original text is unknown",
      );
      expect(text).toContain(
        cs ? "po schválení výsledku" : "after the user approves the result",
      );
      expect(text).toContain(cs ? "symbolickém odkazu" : "a symlink");
      expect(text).toContain(cs ? "místní úpravy" : "local edits");
      expect(text).toContain(cs ? "zálohu" : "backup");
      expect(text).toContain(cs ? "atomicky" : "atomically");
      expect(text).not.toMatch(/scp [^\n]*? (?:<folder>|<složka>)\/AGENTS\.md/);
    }
    for (const text of [kit.stdout, live.stdout]) {
      expect(text).toContain("lazurio update");
      expect(text).toContain("lazurio device version");
    }
    expect(deviceAgentKitRevision).toBeGreaterThan(7);
  });
}
