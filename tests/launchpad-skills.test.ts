import { expect, test } from "bun:test";
import { rename, symlink } from "node:fs/promises";
import { join } from "node:path";
import { skillNames } from "../src/folder/outputs";
import { skillBytesMax, skillsMax } from "../src/folder/read-skills";
import { startLaunchpad } from "../src/launchpad/server";
import { createSkillsRoutes } from "../src/launchpad/skills-routes";
import type { SkillAnswer, SkillsAnswer } from "../src/launchpad/skills-view";
import { readFolderCatalog } from "../src/organizations/catalog";
import {
  type PersonalspaceHolderRead,
  unverifiedPersonalspace,
} from "../src/organizations/personalspace";
import {
  folderFixture,
  heldBy,
  writePersonalspaceModule,
} from "./fixtures/catalog-folder";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// The Launchpad's list of the skills agents find here (F76's addendum of
// 2026-12-27), over a real Folder: what it holds, what one broken skill or a
// link does to it, and that a document is opened only by a path of the list.

const posixTest = test.skipIf(!["darwin", "linux"].includes(process.platform));

const document = (description: string, name = "Check delivery") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# Steps\n\n1. Read it.\n`;

async function skill(home: string, id: string, text: string | Uint8Array) {
  const directory = join(home, ".agents/skills", id);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "SKILL.md"), text);
}

function routes(
  folder: string,
  holder: PersonalspaceHolderRead = unverifiedPersonalspace,
) {
  const made = createSkillsRoutes({
    folder,
    catalog: () => readFolderCatalog(folder, holder),
    holder,
    headers: {},
  });
  const get = (path: string) => {
    const url = new URL(path, "http://launchpad");
    return made.handle(new Request(url), url);
  };
  return {
    get,
    list: async () =>
      ((await (await get("/api/skills")).json()) as SkillsAnswer).groups,
    open: (path: string) =>
      get(`/api/skills/document?${new URLSearchParams({ path })}`),
  };
}

posixTest(
  "the Launchpad lists each home's skills by name and description, and opens one with its text",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = join(folder, "organizations/alpha_GEN3");
      await skill(alpha, "whole", document("For everybody.", "Whole"));
      await skill(
        join(alpha, "workspace/web"),
        "delivery",
        document('"Checks: that no way is billed twice."'),
      );
      // A name is only a directory's where the head gives none, and what
      // holds no document is no skill.
      await skill(
        join(alpha, "workspace/web"),
        "plain",
        "---\ndescription: >\n  In two\n  lines\n---\n",
      );
      await mkdir(join(alpha, ".agents/skills/shared"));
      const app = await startLaunchpad(folder);
      try {
        const session = new URL(app.url);
        const get = (path: string, token = session.hash.slice(1)) =>
          fetch(new URL(path, session), {
            headers: { Authorization: `Bearer ${token}` },
          });
        expect((await get("/api/skills", "other")).status).toBe(403);
        const response = await get("/api/skills");
        expect(response.status).toBe(200);
        const text = await response.text();
        // Never where the Folder is.
        expect(text).not.toContain(folder);
        const { groups } = JSON.parse(text) as SkillsAnswer;
        // The Organization first, then its module; `docs` has none.
        expect(
          groups.map(({ kind, root, name }) => [kind, root, name]),
        ).toEqual([
          ["organization", "organizations/alpha_GEN3", "Alpha Company"],
          ["module", "organizations/alpha_GEN3/workspace/web", "web"],
          ["folder", "", null],
        ]);
        const path =
          "organizations/alpha_GEN3/workspace/web/.agents/skills/delivery/SKILL.md";
        expect(groups[1]).toMatchObject({
          organization: "Alpha Company",
          unread: 0,
          skills: [
            {
              path,
              name: "Check delivery",
              description: "Checks: that no way is billed twice.",
            },
            { name: "plain", description: "In two lines" },
          ],
        });
        expect(groups[2]?.skills.map(({ name }) => name).sort()).toEqual(
          [...skillNames].sort(),
        );

        const open = async (which: string) =>
          (await (
            await get(
              `/api/skills/document?${new URLSearchParams({ path: which })}`,
            )
          ).json()) as SkillAnswer;
        expect(await open(path)).toMatchObject({
          kind: "skill",
          home: { kind: "module", name: "web" },
          skill: { path, name: "Check delivery" },
          managed: false,
          text: "# Steps\n\n1. Read it.",
        });
        // What Lazurio writes says so.
        expect((await open(".agents/skills/ui-craft/SKILL.md")).managed).toBe(
          true,
        );
        expect(
          (
            await fetch(new URL("/api/skills", session), {
              method: "POST",
              headers: {
                Authorization: `Bearer ${session.hash.slice(1)}`,
                Origin: session.origin,
                "Content-Type": "application/json",
              },
              body: "{}",
            })
          ).status,
        ).toBe(405);
      } finally {
        await app.close();
      }
    });
  },
);

posixTest(
  "a skill that cannot be read is counted and spoils no other one, and no link is followed",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = join(folder, "organizations/alpha_GEN3");
      const web = join(alpha, "workspace/web");
      const outside = join(folder, "outside");
      await skill(outside, "secret", document("From elsewhere."));
      await skill(web, "good", document("Works."));
      const unread = {
        "no-head": "# Only a text\n",
        "bad-yaml": "---\nname: x\ndescription: Use when: this\n---\n",
        "no-description": "---\nname: x\n---\n",
        "a-list": "---\n- a\n---\n",
        "long-head": document("x".repeat(9_000)),
        "too-large": `${document("Large.")}${"x".repeat(skillBytesMax)}`,
        "not-text": new Uint8Array([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0xfe]),
      };
      for (const [id, text] of Object.entries(unread))
        await skill(web, id, text);
      const secret = join(outside, ".agents/skills/secret");
      await symlink(secret, join(web, ".agents/skills/linked"));
      await mkdir(join(web, ".agents/skills/linked-file"));
      await symlink(
        join(secret, "SKILL.md"),
        join(web, ".agents/skills/linked-file/SKILL.md"),
      );
      // A home whose whole directory is a link has none.
      await symlink(
        join(outside, ".agents"),
        join(alpha, "workspace/docs/.agents"),
      );

      const { list, open } = routes(folder);
      const groups = await list();
      expect(groups.map(({ root }) => root)).toEqual([
        "organizations/alpha_GEN3/workspace/web",
        "",
      ]);
      expect(groups[0]?.skills.map(({ description }) => description)).toEqual([
        "Works.",
      ]);
      expect(groups[0]?.unread).toBe(Object.keys(unread).length + 2);

      const at = "organizations/alpha_GEN3/workspace";
      for (const path of [
        `${at}/web/.agents/skills/linked/SKILL.md`,
        `${at}/web/.agents/skills/linked-file/SKILL.md`,
        `${at}/docs/.agents/skills/secret/SKILL.md`,
        `${at}/web/.agents/skills/too-large/SKILL.md`,
        // Files that are there, but are no skill of any home.
        "outside/.agents/skills/secret/SKILL.md",
        `${at}/web/../../../../outside/.agents/skills/secret/SKILL.md`,
        `${at}/web/.agents/skills/../skills/good/SKILL.md`,
        `${at}/web/lazurio.module.json`,
        join(outside, ".agents/skills/secret/SKILL.md"),
        "AGENTS.md",
        "",
      ])
        expect([path, (await open(path)).status]).toEqual([path, 404]);
      expect(
        (await open(`${at}/web/.agents/skills/good/SKILL.md`)).status,
      ).toBe(200);
    });
  },
);

posixTest(
  "the personal space's skills are listed only once it is known to be this account's",
  async () => {
    await folderFixture(async (folder) => {
      const module = await writePersonalspaceModule(folder, "ada", "ada", {
        id: "notes",
      });
      await skill(join(folder, "personalspace/ada"), "mine", document("Mine."));
      await skill(module, "note", document("Notes."));
      const roots = async (holder?: PersonalspaceHolderRead) =>
        (await routes(folder, holder).list()).map(({ kind, root }) => [
          kind,
          root,
        ]);
      expect(await roots()).toEqual([["folder", ""]]);
      expect(await roots(heldBy("ada"))).toEqual([
        ["personal", "personalspace/ada"],
        ["module", "personalspace/ada/workspace/notes"],
        ["folder", ""],
      ]);
      const path = "personalspace/ada/.agents/skills/mine/SKILL.md";
      expect((await routes(folder).open(path)).status).toBe(404);
      expect((await routes(folder, heldBy("ada")).open(path)).status).toBe(200);
    });
  },
);

posixTest(
  "a home lists a bounded number of skills and says how many are left",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = join(folder, "organizations/alpha_GEN3");
      for (let index = 0; index < skillsMax + 3; index += 1)
        await skill(alpha, `s${index}`, document("One of many."));
      const [group] = await routes(folder).list();
      expect(group?.skills.length).toBe(skillsMax);
      expect(group?.unread).toBe(3);
    });
  },
);

posixTest(
  "only the queries of the two routes are taken, and a Folder without Organizations still has its own skills",
  async () => {
    await folderFixture(async (folder) => {
      await rename(join(folder, "organizations"), join(folder, "elsewhere"));
      const { get, list } = routes(folder);
      expect((await list()).map(({ kind }) => kind)).toEqual(["folder"]);
      for (const path of [
        "/api/skills?path=x",
        "/api/skills/document",
        "/api/skills/document?file=x",
        "/api/skills/document?path=a&path=b",
      ])
        expect((await get(path)).status).toBe(400);
    });
  },
);
