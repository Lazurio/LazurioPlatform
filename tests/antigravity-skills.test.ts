import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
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
import { dirname, join } from "node:path";
import {
  AntigravitySkillsRefused,
  antigravitySkillRoot,
  antigravitySkillsBehind,
  antigravitySkillsStatePath,
  projectAntigravitySkills,
  writeAntigravitySkillsLocked,
} from "../src/folder/antigravity-skills";
import { applyPreparation } from "../src/folder/apply-preparation";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { withFolderOperationLock } from "../src/folder/lock";
import { manifestOutputPaths, skillNames } from "../src/folder/outputs";
import { executionOs } from "../src/folder/platform";
import { prepareFolderChangeLocked } from "../src/folder/prepare-profile-change";
import { presetProfile } from "../src/folder/presets";
import { readFolderState } from "../src/folder/read-state";
import { neededRefresh } from "../src/folder/refresh-needed";
import { instructionTemplateRevision } from "../src/folder/render";
import { renderSkills } from "../src/folder/skills";
import {
  refreshFolder,
  resumeProfileUpdate,
  updateProfile,
} from "../src/folder/update-profile";
import { refreshFolderWhenBehind } from "../src/update/folder-refresh";
import { binding, organizationWithEntry } from "./fixtures/machine-bindings";

import personal from "./fixtures/machine-context-personal.json";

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
  15_000,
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

      // Unsafe target refuses atomically before writing any skill file.
      await expect(
        readFile(
          join(elsewhere, "config", "skills", skillNames[1], "SKILL.md"),
          "utf8",
        ),
      ).rejects.toThrow();

      // A single symlinked skill file refuses atomically before writing ANY
      // earlier non-conflicting skill file.
      const home2 = join(parent, "home-single-symlink");
      await mkdir(join(home2, antigravitySkillRoot, skillNames[1]), {
        recursive: true,
        mode: 0o700,
      });
      await writeFile(join(elsewhere, "target.md"), "# target\n");
      await symlink(
        join(elsewhere, "target.md"),
        join(home2, antigravitySkillRoot, skillNames[1], "SKILL.md"),
      );
      await expect(
        projectAntigravitySkills(home2, dummy, held),
      ).rejects.toMatchObject({ reason: "antigravity-skills-unsafe" });
      await expect(
        readFile(
          join(home2, antigravitySkillRoot, skillNames[0], "SKILL.md"),
          "utf8",
        ),
      ).rejects.toThrow();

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

posixTest(
  "pre-existing same-named user skill and user-modified projection are preserved and reported as conflicts",
  async () => {
    const { parent, home, folder } = await tempHome(
      "antigravity-skills-conflict-",
    );
    const preset = "hosted-organization-personal";
    const profile = presetProfile(preset, executionOs(process.platform), {
      locale: "en",
    });
    const ownSkillDir = join(home, antigravitySkillRoot, "new-module");
    const ownSkillFile = join(ownSkillDir, "SKILL.md");
    const ownContent =
      "---\nname: new-module\n---\n# My own new-module skill\n";
    try {
      await mkdir(join(folder, "organizations"), {
        recursive: true,
        mode: 0o700,
      });
      // Case 1: person already has their own ~/.gemini/config/skills/new-module/SKILL.md before init.
      await mkdir(ownSkillDir, { recursive: true, mode: 0o700 });
      await writeFile(ownSkillFile, ownContent);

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
        reason: "antigravity-skills-conflict",
        error:
          "Unowned or modified Antigravity skill file: .gemini/config/skills/new-module/SKILL.md",
      });
      // Person's existing file is untouched, while other non-conflicting Lazurio
      // skills ARE projected cleanly and recorded (without adopting `new-module`).
      expect(await readFile(ownSkillFile, "utf8")).toBe(ownContent);
      expect(
        await readFile(
          join(home, antigravitySkillRoot, skillNames[1], "SKILL.md"),
          "utf8",
        ),
      ).toBe(
        await readFile(
          join(folder, ".agents", "skills", skillNames[1], "SKILL.md"),
          "utf8",
        ),
      );
      const afterInitState = JSON.parse(
        await readFile(antigravitySkillsStatePath(home), "utf8"),
      ) as { version: number; skills: Record<string, string> };
      expect(afterInitState.skills["new-module"]).toBeUndefined();
      expect(afterInitState.skills[skillNames[1]]).toBeDefined();

      // Once the person moves their conflicting skill away, refresh projects all shared skills cleanly.
      await rm(ownSkillFile);
      const adopted = await updateProfile(folder, 1, { profile });
      expect(adopted).toEqual({ kind: "unchanged" });
      const projectedBeforeEdit = await readFile(ownSkillFile, "utf8");
      expect(projectedBeforeEdit).toBe(
        await readFile(
          join(folder, ".agents", "skills", "new-module", "SKILL.md"),
          "utf8",
        ),
      );

      // Case 2: person edits a Lazurio-projected skill, then a profile change refreshes the Folder.
      const modifiedContent = `${projectedBeforeEdit}\n<!-- person edit -->\n`;
      await writeFile(ownSkillFile, modifiedContent);
      const updated = await updateProfile(folder, 1, {
        profile: { ...profile, locale: "cs" },
      });
      expect(updated.kind).toBe("updated");
      if (updated.kind !== "updated")
        throw new Error("Expected updated result");
      expect(updated.antigravitySkills).toEqual({
        state: "failed",
        reason: "antigravity-skills-conflict",
        error:
          "Unowned or modified Antigravity skill file: .gemini/config/skills/new-module/SKILL.md",
      });
      // Modified file stays byte-identical, while other Lazurio-owned skills ARE updated!
      expect(await readFile(ownSkillFile, "utf8")).toBe(modifiedContent);
      const updatedOther = await readFile(
        join(home, antigravitySkillRoot, skillNames[1], "SKILL.md"),
        "utf8",
      );
      expect(updatedOther).toContain("generováno Lazuriem");
      expect(updatedOther).toBe(
        await readFile(
          join(folder, ".agents", "skills", skillNames[1], "SKILL.md"),
          "utf8",
        ),
      );
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
  15_000,
);

posixTest(
  "pre-existing unowned skill with identical bytes is never adopted and is preserved on subsequent refreshes",
  async () => {
    const { parent, home, folder } = await tempHome(
      "antigravity-skills-unowned-same-bytes-",
    );
    const preset = "hosted-organization-personal";
    const machine = organizationWithEntry();
    const profile = presetProfile(preset, executionOs(process.platform), {
      locale: "en",
    });
    const identicalSkillDir = join(home, antigravitySkillRoot, "new-module");
    const identicalSkillFile = join(identicalSkillDir, "SKILL.md");
    const renderedEnglish = renderSkills({
      preset,
      machine,
      profile,
    })[".agents/skills/new-module/SKILL.md"];
    try {
      await mkdir(join(folder, "organizations"), {
        recursive: true,
        mode: 0o700,
      });
      await mkdir(identicalSkillDir, { recursive: true, mode: 0o700 });
      await writeFile(identicalSkillFile, renderedEnglish);

      const initialized = await initializeHandoverFolder(folder, {
        preset,
        machine,
        profile,
      });
      expect(initialized).toEqual({
        kind: "initialized",
        revision: 1,
        preset: { name: preset, version: 1, selection: "derived" },
      });

      // Ownership record must NOT adopt the pre-existing file even though its bytes matched.
      const state = JSON.parse(
        await readFile(antigravitySkillsStatePath(home), "utf8"),
      ) as { version: number; skills: Record<string, string> };
      expect(state.version).toBe(1);
      expect(state.skills["new-module"]).toBeUndefined();

      // Subsequent profile change renders different bytes: the pre-existing file is still unowned and preserved.
      const updated = await updateProfile(folder, 1, {
        profile: { ...profile, locale: "cs" },
      });
      expect(updated.kind).toBe("updated");
      if (updated.kind !== "updated")
        throw new Error("Expected updated result");
      expect(updated.antigravitySkills).toEqual({
        state: "failed",
        reason: "antigravity-skills-conflict",
        error:
          "Unowned or modified Antigravity skill file: .gemini/config/skills/new-module/SKILL.md",
      });
      expect(await readFile(identicalSkillFile, "utf8")).toBe(renderedEnglish);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
  15_000,
);

posixTest(
  "existing local workstation Folder at current template revision refreshes on update when ~/.gemini/config/skills is missing",
  async () => {
    const { parent, home, folder } = await tempHome(
      "antigravity-skills-local-update-",
    );
    const profile = presetProfile("local", executionOs(process.platform), {
      locale: "cs",
    });
    const prevHome = process.env.HOME;
    try {
      // Simulate an existing local Folder initialized before Antigravity projection existed.
      await initializeFolder(folder, profile);
      await expect(
        readFile(
          join(home, antigravitySkillRoot, skillNames[0], "SKILL.md"),
          "utf8",
        ),
      ).rejects.toThrow();

      // Unrelated HOME sees nothing needed; the workstation's real HOME sees the missing projection.
      expect(
        await neededRefresh(
          folder,
          instructionTemplateRevision,
          undefined,
          parent,
        ),
      ).toBeNull();
      const needed = await neededRefresh(
        folder,
        instructionTemplateRevision,
        undefined,
        home,
      );
      expect(needed?.command[0]).toBe("profile-update");

      // lazurio update runs the returned refresh command with the workstation HOME and projects all skills.
      const commands: (readonly string[])[] = [];
      const outcome = await refreshFolderWhenBehind({
        base: parent,
        folder,
        product: instructionTemplateRevision,
        env: { HOME: home },
        operatorFolder: async () => undefined,
        run: async (command, _timeout, env) => {
          commands.push(command);
          process.env.HOME = env?.HOME;
          try {
            const result = await updateProfile(folder, 1, { profile });
            return {
              exitCode: 0,
              stdout: JSON.stringify(result),
              stderr: "",
            };
          } finally {
            process.env.HOME = prevHome;
          }
        },
      });
      expect(outcome).toEqual({ state: "unchanged" });
      expect(commands).toHaveLength(1);
      expect(commands[0]?.slice(1, 4)).toEqual([
        "profile-update",
        "--folder",
        folder,
      ]);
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
      // Once projected, update needs no further refresh.
      expect(
        await neededRefresh(
          folder,
          instructionTemplateRevision,
          undefined,
          home,
        ),
      ).toBeNull();
    } finally {
      process.env.HOME = prevHome;
      await rm(parent, { recursive: true, force: true });
    }
  },
);

posixTest(
  "antigravitySkillsBehind does not loop on user-customized conflicting skills, while still detecting missing or outdated Lazurio-owned skills",
  async () => {
    const { parent, home, folder } = await tempHome(
      "antigravity-skills-behind-conflict-",
    );
    const preset = "hosted-organization-personal";
    const machine = organizationWithEntry();
    const profileEn = presetProfile(preset, executionOs(process.platform), {
      locale: "en",
    });
    const ownSkillDir = join(home, antigravitySkillRoot, "new-module");
    const ownSkillFile = join(ownSkillDir, "SKILL.md");
    const ownContent =
      "---\nname: new-module\n---\n# Custom unmanaged user skill\n";
    try {
      await mkdir(join(folder, "organizations"), {
        recursive: true,
        mode: 0o700,
      });
      // 1. Pre-existing unmanaged conflicting skill: projectAntigravitySkills
      //    refuses without overwriting, AND antigravitySkillsBehind returns
      //    false so refresh-needed does not loop endlessly.
      await mkdir(ownSkillDir, { recursive: true, mode: 0o700 });
      await writeFile(ownSkillFile, ownContent);
      const initialized = await initializeHandoverFolder(folder, {
        preset,
        machine,
        profile: profileEn,
      });
      expect(initialized.kind).toBe("initialized");
      if (initialized.kind !== "initialized")
        throw new Error("Expected initialized result");
      expect(initialized.antigravitySkills?.reason).toBe(
        "antigravity-skills-conflict",
      );
      expect(await readFile(ownSkillFile, "utf8")).toBe(ownContent);

      const { preferences } = await readFolderState(join(folder, ".lazurio"));
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        false,
      );
      expect(
        await neededRefresh(folder, instructionTemplateRevision, folder, home),
      ).toBeNull();

      // Removing the unmanaged conflict immediately exposes the missing skills
      // as behind; projecting them brings antigravitySkillsBehind back to false.
      await rm(ownSkillFile);
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        true,
      );
      const renderedEn = renderSkills({
        preset,
        machine,
        profile: profileEn,
      });
      const docsEn = Object.fromEntries(
        skillNames.map((name) => [
          name,
          renderedEn[`.agents/skills/${name}/SKILL.md`],
        ]),
      ) as Readonly<Record<(typeof skillNames)[number], string>>;
      await projectAntigravitySkills(home, docsEn, held);
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        false,
      );

      // 2. When a Lazurio-owned skill becomes outdated (e.g. preferences
      //    changed to another locale while disk still has the prior owned
      //    version), antigravitySkillsBehind returns true and becomes false
      //    once projectAntigravitySkills updates it.
      const csPreferences = Object.freeze({
        ...preferences,
        profile: Object.freeze({ ...profileEn, locale: "cs" as const }),
      });
      expect(await antigravitySkillsBehind(folder, csPreferences, home)).toBe(
        true,
      );
      const renderedCs = renderSkills({
        preset,
        machine,
        profile: csPreferences.profile,
      });
      const docsCs = Object.fromEntries(
        skillNames.map((name) => [
          name,
          renderedCs[`.agents/skills/${name}/SKILL.md`],
        ]),
      ) as Readonly<Record<(typeof skillNames)[number], string>>;
      await projectAntigravitySkills(home, docsCs, held);
      expect(await antigravitySkillsBehind(folder, csPreferences, home)).toBe(
        false,
      );

      // 3. When the person edits a previously projected skill in place:
      //    - If all OTHER skills are current, antigravitySkillsBehind returns
      //      false (no infinite behind loop).
      //    - If ANOTHER Lazurio-owned skill becomes outdated or missing while
      //      the customized skill stays conflicted, antigravitySkillsBehind
      //      returns TRUE (conflict NEVER masks real updates to other skills!).
      //    - Running projectAntigravitySkills updates the other Lazurio-owned
      //      skills, keeps the customized skill untouched, reports the
      //      conflict, and brings antigravitySkillsBehind right back to false!
      const editedContent = `${docsCs["new-module"]}\n<!-- custom edit -->\n`;
      await writeFile(ownSkillFile, editedContent);
      expect(await antigravitySkillsBehind(folder, csPreferences, home)).toBe(
        false,
      );
      await expect(
        projectAntigravitySkills(home, docsCs, held),
      ).rejects.toMatchObject({ reason: "antigravity-skills-conflict" });
      expect(await readFile(ownSkillFile, "utf8")).toBe(editedContent);
      expect(await antigravitySkillsBehind(folder, csPreferences, home)).toBe(
        false,
      );

      // Now a real update arrives (locale changes back to English) while
      // `new-module` remains user-customized: other Lazurio-owned skills MUST
      // NOT be masked!
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        true,
      );
      await expect(
        projectAntigravitySkills(home, docsEn, held),
      ).rejects.toMatchObject({ reason: "antigravity-skills-conflict" });
      expect(await readFile(ownSkillFile, "utf8")).toBe(editedContent);
      expect(
        await readFile(
          join(home, antigravitySkillRoot, skillNames[1], "SKILL.md"),
          "utf8",
        ),
      ).toBe(docsEn[skillNames[1]]);
      // After applying the non-conflicting updates, behind returns false (no loop).
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        false,
      );

      // Deleting another Lazurio-owned skill while `new-module` is customized is
      // also detected and restored without touching `new-module`!
      const otherSkillFile = join(
        home,
        antigravitySkillRoot,
        skillNames[1],
        "SKILL.md",
      );
      await rm(otherSkillFile);
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        true,
      );
      await expect(
        projectAntigravitySkills(home, docsEn, held),
      ).rejects.toMatchObject({ reason: "antigravity-skills-conflict" });
      expect(await readFile(otherSkillFile, "utf8")).toBe(
        docsEn[skillNames[1]],
      );
      expect(await readFile(ownSkillFile, "utf8")).toBe(editedContent);
      expect(await antigravitySkillsBehind(folder, preferences, home)).toBe(
        false,
      );
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const [preset, schema, interrupted] of [
  ["hosted-personal", 7, false],
  ["hosted-organization-personal", 7, false],
  ["hosted-personal", 7, true],
  ["hosted-personal", 8, false],
  ["hosted-organization-personal", 8, false],
] as const) {
  posixTest(
    `refresh removes owned retired skills from all three harnesses in ${preset} from schema ${schema}${interrupted ? " after interrupted removal" : ""}`,
    async () => {
      const { parent, home, folder } = await tempHome("retired-skills-");
      const isPersonal = preset === "hosted-personal";
      const machine = isPersonal ? binding(personal) : organizationWithEntry();
      const profile = presetProfile(preset, executionOs(process.platform));
      try {
        await mkdir(join(folder, "organizations"), {
          recursive: true,
          mode: 0o700,
        });
        if (isPersonal)
          await mkdir(join(folder, "personalspace"), { mode: 0o700 });
        await initializeHandoverFolder(folder, { preset, machine, profile });

        const legacy = "---\nname: legacy-generated-skill\n---\n";
        const names = [
          ...(schema === 7 ? ["oponentura"] : []),
          ...(schema === 7 || !isPersonal ? ["henry-review"] : []),
          ...(schema === 7 && isPersonal ? ["admin-request"] : []),
        ];
        const manifestPath = join(folder, ".lazurio", "instructions.json");
        const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
        // These manifests predate automate. Omit both its digests and files.
        const previous: Record<string, string> = {};
        for (const [path, digest] of Object.entries<string>(manifest.outputs)) {
          if (path.includes("/automate/")) await rm(join(folder, path));
          else previous[path] = digest;
        }
        for (const path of manifestOutputPaths[schema]) {
          if (
            schema === 8 &&
            isPersonal &&
            /\/(admin-request|henry-review)\//.test(path)
          )
            continue;
          if (previous[path] !== undefined) continue;
          const absolute = join(folder, path);
          await mkdir(dirname(absolute), { recursive: true, mode: 0o700 });
          await writeFile(absolute, legacy, { mode: 0o600 });
          previous[path] = createHash("sha256").update(legacy).digest("hex");
        }
        const templateRevision =
          schema === 7 ? "base-instructions-198" : "base-instructions-199";
        const agentsPath = join(folder, "AGENTS.md");
        const agents = (await readFile(agentsPath, "utf8")).replace(
          instructionTemplateRevision,
          templateRevision,
        );
        await writeFile(agentsPath, agents);
        previous["AGENTS.md"] = createHash("sha256")
          .update(agents)
          .digest("hex");
        await writeFile(
          manifestPath,
          JSON.stringify({
            ...manifest,
            schemaVersion: schema,
            templateRevision,
            outputs: previous,
          }),
        );
        const legacyProjection = Object.fromEntries(
          names.map((name) => [name, legacy]),
        );
        const activeProjection = renderSkills({ preset, machine, profile });
        await projectAntigravitySkills(
          home,
          {
            ...Object.fromEntries(
              skillNames.flatMap((name) => {
                if (name === "automate") return [];
                const content =
                  activeProjection[`.agents/skills/${name}/SKILL.md`];
                return content === undefined ? [] : [[name, content]];
              }),
            ),
            ...legacyProjection,
          },
          held,
        );

        const neighboringFile = join(
          folder,
          ".agents",
          "skills",
          "henry-review",
          "notes.md",
        );
        await mkdir(dirname(neighboringFile), { recursive: true, mode: 0o700 });
        await writeFile(neighboringFile, "User notes");
        if (interrupted) {
          expect(
            await withFolderOperationLock(
              join(folder, ".lazurio"),
              (assertHeld) =>
                prepareFolderChangeLocked(
                  folder,
                  { kind: "handover", machine },
                  assertHeld,
                ),
            ),
          ).toMatchObject({ kind: "prepared", nextRevision: 2 });
          await expect(
            applyPreparation(folder, async (step) => {
              if (step === "renamed:.agents/skills/admin-request/SKILL.md")
                throw new Error("interrupted removal");
            }),
          ).rejects.toThrow("interrupted removal");
          expect(await resumeProfileUpdate(folder, 2)).toMatchObject({
            kind: "recovered",
            revision: 2,
          });
        } else {
          expect(await refreshFolder(folder, machine)).toMatchObject({
            kind: "refreshed",
            revision: 2,
          });
        }
        expect(await refreshFolder(folder, machine)).toEqual({
          kind: "unchanged",
        });
        for (const name of names) {
          for (const root of [
            join(folder, ".agents", "skills"),
            join(folder, ".claude", "skills"),
            join(home, antigravitySkillRoot),
          ]) {
            await expect(
              lstat(join(root, name, "SKILL.md")),
            ).rejects.toMatchObject({ code: "ENOENT" });
          }
        }
        const updated = JSON.parse(await readFile(manifestPath, "utf8"));
        const projected = JSON.parse(
          await readFile(antigravitySkillsStatePath(home), "utf8"),
        );
        expect(updated.schemaVersion).toBe(10);
        for (const name of names) {
          expect(
            updated.outputs[`.agents/skills/${name}/SKILL.md`],
          ).toBeUndefined();
          expect(projected.skills[name]).toBeUndefined();
        }
        if (!isPersonal) {
          expect(
            updated.outputs[".agents/skills/admin-request/SKILL.md"],
          ).toBeDefined();
          expect(projected.skills["admin-request"]).toBeDefined();
        }
        expect(await readFile(neighboringFile, "utf8")).toBe("User notes");
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
    15_000,
  );
}
