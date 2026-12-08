import { expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireFolderBoundary } from "../src/folder/handover-layout";
import {
  buddyLayerPaths,
  buddyRulesPath,
  buddySkillPath,
} from "../src/folder/outputs";
import {
  initializeMachineFolder,
  refreshMachineFolder,
} from "../src/machine/cli";
import { binding } from "./fixtures/machine-bindings";
import personal from "./fixtures/machine-context-personal.json";

// Buddy GEN3's Lazurio layer in `.agents/buddy/` (root decision 0210, F14's
// addendum of 2026-10-21) is no longer written: Buddy GEN3 is gone (plan
// LZD-0033 R9). A Folder whose binding names no Buddy GEN4 removes the files
// Lazurio owned of it at every change, and leaves every other file there and
// any path that is no regular file of its own. Buddy GEN4's folder is tested
// in tests/folder-buddy-gen4.test.ts.

const machine = binding(personal);
const noChoices = {
  preset: undefined,
  locale: undefined,
  detail: undefined,
  coordination: undefined,
} as const;

async function setup() {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "folder-buddy-")));
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o700 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const initialized = await initializeMachineFolder(folder, machine, {
    ...noChoices,
    locale: "cs",
  });
  expect(initialized.code).toBe(0);
  return { parent, folder };
}

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

const posix = test.skipIf(process.platform === "win32");

test("the paths Lazurio owned of the layer stay listed for their removal", () => {
  expect([...buddyLayerPaths]).toEqual([
    ".agents/buddy/.hermes.md",
    ".agents/buddy/skills/lazurio/lazurio-t3-orchestration/SKILL.md",
    ".agents/buddy/skills/lazurio/lazurio-mausbot/SKILL.md",
    ".agents/buddy/skills/lazurio/lazurio-buddy-pomocnici/SKILL.md",
  ]);
});

posix(
  "a new Folder has no layer, and its top level stays within the claimed boundary",
  async () => {
    const { parent, folder } = await setup();
    try {
      for (const path of buddyLayerPaths)
        expect(await exists(join(folder, path))).toBe(false);
      await requireFolderBoundary(folder, true);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

posix(
  "a refresh removes the layer files an earlier release wrote, and keeps every other file in his working directory",
  async () => {
    const { parent, folder } = await setup();
    try {
      for (const path of buddyLayerPaths) {
        await mkdir(join(folder, path, ".."), { recursive: true });
        await writeFile(join(folder, path), "An earlier release\n", {
          mode: 0o600,
        });
      }
      const own = join(folder, ".agents", "buddy", "notes.md");
      await writeFile(own, "Buddy's own file\n");
      const beside = join(
        folder,
        ".agents",
        "buddy",
        "skills",
        "mine",
        "SKILL.md",
      );
      await mkdir(join(beside, ".."), { recursive: true });
      await writeFile(beside, "Kept beside the Lazurio skills\n");
      expect(await refreshMachineFolder(folder, machine)).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
      for (const path of buddyLayerPaths)
        expect(await exists(join(folder, path))).toBe(false);
      expect(await readFile(own, "utf8")).toBe("Buddy's own file\n");
      expect(await readFile(beside, "utf8")).toBe(
        "Kept beside the Lazurio skills\n",
      );
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

posix(
  "a symlink at a layer path is left as it is and its target is never touched; a refresh still succeeds",
  async () => {
    const { parent, folder } = await setup();
    try {
      const target = join(parent, "outside.md");
      await writeFile(target, "Outside the Folder\n");
      await mkdir(join(folder, buddyRulesPath, ".."), { recursive: true });
      await symlink(target, join(folder, buddyRulesPath));
      const skill = join(folder, buddySkillPath("lazurio-mausbot"));
      await mkdir(join(skill, ".."), { recursive: true });
      await writeFile(skill, "An earlier release\n");
      expect((await refreshMachineFolder(folder, machine)).code).toBe(0);
      expect(await readFile(target, "utf8")).toBe("Outside the Folder\n");
      expect((await lstat(join(folder, buddyRulesPath))).isSymbolicLink()).toBe(
        true,
      );
      expect(await exists(skill)).toBe(false);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);
