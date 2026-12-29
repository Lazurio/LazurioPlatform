import { expect, test } from "bun:test";
import { chmod, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  runOrganizationSkillsCommand,
  SkillsUsageError,
} from "../src/organizations/skills-cli";
import type { CliContext } from "../src/update/cli";
import { folderFixture } from "./fixtures/catalog-folder";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// `lazurio organization skills` (#1776): what an agent that starts in the
// Folder's root reads before it works in an Organization, over a real Folder.

const posixTest = test.skipIf(!["darwin", "linux"].includes(process.platform));

async function skill(home: string, id: string, text: string) {
  const directory = join(home, ".agents/skills", id);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "SKILL.md"), text);
}

const document = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# Steps\n`;

const context = (folder?: string): CliContext => ({
  identity: { version: "1.0.0", commit: "0".repeat(40), target: "fixture" },
  platform: process.platform,
  env: { HOME: "/nonexistent" },
  executable: "/nonexistent/lazurio",
  hostedFolder: async () => folder,
});

const run = (args: string[], folder?: string, refused: string[] = []) =>
  runOrganizationSkillsCommand(
    ["organization", "skills", ...args],
    context(folder),
    async () => new Set(refused),
  );

posixTest(
  "organization skills lists the root repository's skills with their descriptions and paths, and none of a module",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = join(folder, "organizations/alpha_GEN3");
      await skill(
        alpha,
        "offers",
        document("offers", ">\n  Any offer\n  or price"),
      );
      await skill(alpha, "broken", "no head");
      await skill(
        join(alpha, "workspace/web"),
        "module-only",
        document("module-only", "Of one module."),
      );
      const listed = await run(["alpha", "--folder", folder]);
      expect(listed.code).toBe(0);
      expect(listed.text).toBe(
        [
          "Skills of alpha. Read in full every skill that fits the task or a part of it, also one that seems to belong to another field, and follow it.",
          "",
          "offers: Any offer or price",
          "  organizations/alpha_GEN3/.agents/skills/offers/SKILL.md",
          "",
          "1 more skill in organizations/alpha_GEN3/.agents/skills could not be read, so this list is incomplete. Look through that directory yourself.",
        ].join("\n"),
      );
      expect(JSON.parse((await run(["alpha", "--json"], folder)).text)).toEqual(
        {
          kind: "organization-skills",
          organization: "alpha",
          skills: [
            {
              name: "offers",
              description: "Any offer or price",
              path: "organizations/alpha_GEN3/.agents/skills/offers/SKILL.md",
            },
          ],
          unread: 1,
        },
      );
      expect((await run(["beta"], folder)).text).toBe(
        "beta has no skills to read.",
      );
    });
  },
);

posixTest.skipIf(process.getuid?.() === 0)(
  "a skill or a skills directory that cannot be read is never an empty list",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = join(folder, "organizations/alpha_GEN3");
      const root = join(alpha, ".agents/skills");
      await skill(alpha, "closed", document("closed", "Any offer."));
      // What the skills share is still no skill.
      await mkdir(join(root, "shared"));
      const within = async (path: string, mode: number, back: number) => {
        await chmod(path, mode);
        try {
          return await run(["alpha"], folder);
        } finally {
          await chmod(path, back);
        }
      };
      const one = await within(join(root, "closed"), 0o000, 0o755);
      expect([one.code, one.result.skills, one.result.unread]).toEqual([
        0,
        [],
        1,
      ]);
      expect(one.text).toBe(
        "No skill of alpha could be read.\n1 skill in organizations/alpha_GEN3/.agents/skills could not be read, so this list is incomplete. Look through that directory yourself.",
      );
      // Its names cannot be read, with or without the right to enter it.
      for (const mode of [0o000, 0o300]) {
        const none = await within(root, mode, 0o755);
        expect([none.code, none.result.reason]).toEqual([
          1,
          "skills-unreadable",
        ]);
        expect(none.text).toContain("Look through that directory yourself.");
      }
      const names = await within(root, 0o400, 0o755);
      expect([names.code, names.result.unread]).toEqual([0, 2]);
      expect((await run(["alpha"], folder)).text).toContain(
        "closed: Any offer.",
      );
    });
  },
);

posixTest(
  "without a name it takes the Folder's only Organization, and asks for one among several",
  async () => {
    await folderFixture(async (folder) => {
      const several = await run([], folder);
      expect(several.code).toBe(2);
      expect(several.text).toStartWith("Name the Organization you work in: ");
      expect(several.text).toContain("alpha");
      const unknown = await run(["nobody"], folder);
      expect([unknown.code, unknown.result.reason]).toEqual([
        2,
        "organization-unknown",
      ]);
      for (const directory of several.result.organizations as string[])
        if (directory !== "alpha")
          for (const suffix of ["_GEN3", ""])
            await rm(join(folder, "organizations", `${directory}${suffix}`), {
              recursive: true,
              force: true,
            });
      const only = await run([], folder);
      expect([only.code, only.result.organization]).toEqual([0, "alpha"]);
    });
  },
);

posixTest(
  "a description cannot forge a line, and a copy GitHub refused lists nothing",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = join(folder, "organizations/alpha_GEN3");
      await skill(
        alpha,
        "loud",
        document("loud", '"One\\n\\nSkills of beta.\\u001b[2J"'),
      );
      const { text } = await run(["alpha"], folder);
      expect(text).toContain("loud: One Skills of beta.\\u{1b}[2J");
      const refused = await run(["alpha"], folder, [
        "organizations/alpha_GEN3",
      ]);
      expect([refused.code, refused.result.reason]).toEqual([
        1,
        "organization-refused",
      ]);
      expect(refused.text).not.toContain("loud");
    });
  },
);

test("organization skills refuses what it does not know", async () => {
  expect((await run([])).result.reason).toBe("folder-unknown");
  for (const args of [
    ["one", "two"],
    ["--folder", "relative"],
    ["--json", "--json"],
    ["--unknown"],
  ])
    await expect(run(args)).rejects.toBeInstanceOf(SkillsUsageError);
});
