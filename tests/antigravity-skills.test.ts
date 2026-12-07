import { expect, test } from "bun:test";
import {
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
import {
  AntigravitySkillsRefused,
  antigravitySkillRoot,
  antigravitySkillsBehind,
  projectAntigravitySkills,
  writeAntigravitySkillsLocked,
} from "../src/folder/antigravity-skills";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { skillNames } from "../src/folder/outputs";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { readFolderState } from "../src/folder/read-state";
import { neededRefresh } from "../src/folder/refresh-needed";
import { instructionTemplateRevision } from "../src/folder/render";
import { updateProfile } from "../src/folder/update-profile";
import { refreshFolderWhenBehind } from "../src/update/folder-refresh";
import { organizationWithEntry } from "./fixtures/machine-bindings";

const posixTest = test.skipIf(process.platform === "win32");
const held = async () => {};

async function tempHome(prefix: string) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  const home = join(parent, "home");
  await mkdir(home, { mode: 0o700 });
  return { parent, home, folder: join(home, "Lazurio") };
}

posixTest(
  "hosted Folder initialization and profile updates project all shared skills into ~/.gemini/config/skills while keeping user skills untouched",
  async () => {
    const { parent, home, folder } = await tempHome("antigravity-skills-");
    const preset = "hosted-organization-personal";
    const profile = presetProfile(preset, executionOs(process.platform), {
      locale: "en",
    });
    const userSkillDir = join(home, antigravitySkillRoot, "my-custom-skill");
    const userSkillFile = join(userSkillDir, "SKILL.md");
    const userConfig = join(home, ".gemini", "config", "mcp_config.json");
    try {
      await mkdir(join(folder, "organizations"), {
        recursive: true,
        mode: 0o700,
      });
      await mkdir(userSkillDir, { recursive: true, mode: 0o700 });
      await writeFile(userSkillFile, "---\nname: my-custom-skill\n---\n");
      await writeFile(userConfig, '{"mcpServers":{}}\n');

      const initialized = await initializeHandoverFolder(folder, {
        preset,
        machine: organizationWithEntry(),
        profile,
      });
      expect(initialized).toEqual({
        kind: "initialized",
        revision: 1,
        preset: { name: preset, version: 1, selection: "derived" },
      });

      for (const name of skillNames) {
        const expected = await readFile(
          join(folder, ".agents", "skills", name, "SKILL.md"),
          "utf8",
        );
        const projected = await readFile(
          join(home, antigravitySkillRoot, name, "SKILL.md"),
          "utf8",
        );
        expect(projected).toBe(expected);
      }

      // Person's own skills and config beside Lazurio's stay untouched.
      expect(await readFile(userSkillFile, "utf8")).toBe(
        "---\nname: my-custom-skill\n---\n",
      );
      expect(await readFile(userConfig, "utf8")).toBe('{"mcpServers":{}}\n');

      const { preferences } = await readFolderState(join(folder, ".lazurio"));
      expect(await antigravitySkillsBehind(folder, preferences)).toBe(false);
      expect(
        await neededRefresh(folder, instructionTemplateRevision, folder),
      ).toBeNull();

      // Locale update refreshes ~/.gemini/config/skills byte-identically.
      const updated = await updateProfile(folder, 1, {
        profile: { ...profile, locale: "cs" },
      });
      expect(updated).toEqual({ kind: "updated", revision: 2 });
      for (const name of skillNames) {
        const expected = await readFile(
          join(folder, ".agents", "skills", name, "SKILL.md"),
          "utf8",
        );
        const projected = await readFile(
          join(home, antigravitySkillRoot, name, "SKILL.md"),
          "utf8",
        );
        expect(projected).toBe(expected);
        expect(projected).toContain("generováno Lazuriem");
      }

      // Removing a projected skill marks the hosted Folder behind for update.
      await rm(join(home, antigravitySkillRoot, skillNames[0], "SKILL.md"));
      expect(
        (await neededRefresh(folder, instructionTemplateRevision, folder))
          ?.command,
      ).toEqual(["machine", "folder-refresh"]);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

posixTest(
  "local Folder projects into HOME only when directly inside HOME, never into unrelated parent folders",
  async () => {
    const { parent, home, folder } = await tempHome(
      "antigravity-skills-local-",
    );
    const otherHome = join(parent, "other-home");
    try {
      await mkdir(otherHome, { mode: 0o700 });
      await initializeFolder(
        folder,
        presetProfile("local", executionOs(process.platform), { locale: "cs" }),
      );
      // Temp folder is not under process.env.HOME: nothing written in home.
      expect(
        await writeAntigravitySkillsLocked(folder, held, otherHome),
      ).toBeUndefined();
      await expect(
        readFile(
          join(home, antigravitySkillRoot, skillNames[0], "SKILL.md"),
          "utf8",
        ),
      ).rejects.toThrow();

      // When HOME matches dirname(folder), all shared skills project there.
      expect(
        await writeAntigravitySkillsLocked(folder, held, home),
      ).toBeUndefined();
      for (const name of skillNames) {
        expect(
          await readFile(
            join(home, antigravitySkillRoot, name, "SKILL.md"),
            "utf8",
          ),
        ).toBe(
          await readFile(
            join(folder, ".agents", "skills", name, "SKILL.md"),
            "utf8",
          ),
        );
      }
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

posixTest(
  "symlinked ~/.gemini directory or skill file is refused and reported without aborting the Folder change",
  async () => {
    const { parent, home, folder } = await tempHome(
      "antigravity-skills-unsafe-",
    );
    const elsewhere = join(parent, "elsewhere");
    const preset = "hosted-organization-personal";
    const profile = presetProfile(preset, executionOs(process.platform));
    try {
      await mkdir(join(folder, "organizations"), {
        recursive: true,
        mode: 0o700,
      });
      await mkdir(elsewhere, { mode: 0o700 });
      await symlink(elsewhere, join(home, ".gemini"));

      // Direct projection refuses symlinks explicitly.
      const dummy = Object.fromEntries(
        skillNames.map((name) => [name, `---\nname: ${name}\n---\n`]),
      ) as Readonly<Record<(typeof skillNames)[number], string>>;
      await expect(
        projectAntigravitySkills(home, dummy, held),
      ).rejects.toBeInstanceOf(AntigravitySkillsRefused);

      // Folder initialization still succeeds and reports antigravitySkills failure.
      const initialized = await initializeHandoverFolder(folder, {
        preset,
        machine: organizationWithEntry(),
        profile,
      });
      expect(initialized.kind).toBe("initialized");
      if (initialized.kind !== "initialized")
        throw new Error("Expected initialized result");
      expect(initialized.antigravitySkills).toEqual({
        state: "failed",
        reason: "antigravity-skills-unsafe",
        error:
          "Unsafe Antigravity skill file: .gemini/config/skills/new-module/SKILL.md",
      });

      // folder-refresh surfaces the failure reason to lazurio update.
      const outcome = await refreshFolderWhenBehind({
        base: parent,
        folder,
        product: instructionTemplateRevision,
        env: {},
        operatorFolder: async () => folder,
        run: async () => ({
          exitCode: 0,
          stdout: JSON.stringify({
            kind: "refreshed",
            revision: 1,
            antigravitySkills: {
              state: "failed",
              reason: "antigravity-skills-unsafe",
              error: "Unsafe Antigravity skills directory: .gemini",
            },
          }),
          stderr: "",
        }),
      });
      expect(outcome).toEqual({
        state: "failed",
        reason: "antigravity-skills-unsafe",
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);
