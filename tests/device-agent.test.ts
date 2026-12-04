import { expect, test } from "bun:test";
import {
  type DeviceFolder,
  deviceSectionOf,
  headingIndex,
  runDeviceCommand,
} from "../src/device/cli";
import {
  deviceAgentHeading,
  deviceAgentKit,
  deviceAgentKitRevision,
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
      /^ssh -n ALIAS "if lazurio device version >\/dev\/null 2>&1; then lazurio device [a-z0-9 ]+; else [^"]+; fi"$/,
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
