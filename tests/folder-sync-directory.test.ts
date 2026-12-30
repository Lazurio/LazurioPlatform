import { expect, spyOn, test } from "bun:test";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPreparation } from "../src/folder/apply-preparation";
import { initializeFolder } from "../src/folder/initialize-folder";
import { prepareProfileChange } from "../src/folder/prepare-profile-change";
import { presetProfile } from "../src/folder/presets";
import { resumeProfileUpdate } from "../src/folder/update-profile";

const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

// Fail the first directory sync after AGENTS.md has moved into place.
// Recovery must recognise the rename before the next checkpoint.
for (const failClose of [false, true]) {
  test(`recovery after a rename when ${failClose ? "sync and close fail" : "sync fails"}`, async () => {
    const parent = await fs.realpath(
      await fs.mkdtemp(join(tmpdir(), "folder-sync-")),
    );
    const folder = join(parent, "Lazurio");
    const state = join(folder, ".lazurio");
    const profile = presetProfile("local", "linux", { detail: "concise" });
    try {
      await initializeFolder(folder, profile);
      await prepareProfileChange(folder, 1, {
        profile: { ...profile, detail: "technical" },
      });
      const expected = await fs.readFile(
        join(state, "transaction", "AGENTS.md"),
      );
      const syncError = new Error("Directory sync failed");
      const closeError = new Error("Directory close failed");
      const directory = await fs.open(folder, flags);
      const close = directory.close.bind(directory);
      const opens = spyOn(fs, "open");
      try {
        spyOn(directory, "sync").mockRejectedValueOnce(syncError);
        const closes = spyOn(directory, "close");
        if (failClose) closes.mockRejectedValueOnce(closeError);
        await expect(
          applyPreparation(folder, async (step) => {
            if (step !== "renamed:AGENTS.md") return;
            opens.mockImplementationOnce(async (path, mode) => {
              expect(path).toBe(folder);
              expect(mode).toBe(flags);
              return directory;
            });
          }),
        ).rejects.toBe(failClose ? closeError : syncError);
        expect(closes).toHaveBeenCalledTimes(1);
      } finally {
        opens.mockRestore();
        if (directory.fd !== -1) await close();
      }

      expect(await fs.readFile(join(folder, "AGENTS.md"))).toEqual(expected);
      expect(await resumeProfileUpdate(folder, 2)).toEqual({
        kind: "recovered",
        revision: 2,
      });
      expect(await fs.readFile(join(folder, "AGENTS.md"))).toEqual(expected);
      expect(
        (await fs.readdir(join(state, "history", "revision-2"))).sort(),
      ).toEqual(["before.json", "prepared.json"]);
    } finally {
      await fs.rm(parent, { recursive: true, force: true });
    }
  });
}
