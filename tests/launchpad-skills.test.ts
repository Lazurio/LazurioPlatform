import { expect, test } from "bun:test";
import { rename, symlink } from "node:fs/promises";
import { join } from "node:path";
import { refusedCheckouts, type SyncEntry } from "../src/content/sync-record";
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

// The Launchpad's list of the skills of the Organizations and of the person
// (F76's addenda of 2026-12-27 and 2026-12-29), over a real Folder: what it
// holds, what one broken skill, a link or a lost access does to it, and that a
// document is opened only by a path of the list. Whom and where the Launchpad answers at all is in
// `launchpad-web.test.ts`, with the screens.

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
  refused: ReadonlySet<string> = new Set(),
  writes: (root: string) => Promise<boolean> = async () => false,
) {
  const made = createSkillsRoutes({
    folder,
    catalog: () => readFolderCatalog(folder, holder),
    refused: async () => refused,
    holder,
    writes,
    headers: {},
  });
  const get = (path: string, method = "GET") => {
    const url = new URL(path, "http://launchpad");
    return made.handle(new Request(url, { method }), url);
  };
  return {
    get,
    list: async () =>
      ((await (await get("/api/skills")).json()) as SkillsAnswer).groups,
    open: (path: string) =>
      get(`/api/skills/document?${new URLSearchParams({ path })}`),
    writes: (root: string) =>
      get(`/api/skills/write?${new URLSearchParams({ root })}`),
  };
}

posixTest(
  "the Launchpad lists the skills of an Organization's root repository alone, and opens one with its text",
  async () => {
    await folderFixture(async (folder) => {
      const root = "organizations/alpha_GEN3";
      const alpha = join(folder, root);
      await skill(
        alpha,
        "delivery",
        document('"Checks: that no way is billed twice."'),
      );
      // A name is only a directory's where the head gives none, and what
      // holds no document is no skill.
      await skill(
        alpha,
        "plain",
        "---\ndescription: >\n  In two\n  lines\n---\n",
      );
      await mkdir(join(alpha, ".agents/skills/shared"));
      // A module's and the Folder's own are none of the Organization's.
      await skill(join(alpha, "workspace/web"), "inner", document("Inner."));
      await skill(folder, "outer", document("Outer."));
      const { get, open } = routes(folder);
      const response = await get("/api/skills");
      expect(response.status).toBe(200);
      const text = await response.text();
      // Never where the Folder is.
      expect(text).not.toContain(folder);
      const { groups } = JSON.parse(text) as SkillsAnswer;
      const path = `${root}/.agents/skills/delivery/SKILL.md`;
      expect(groups[0]).toEqual({
        kind: "organization",
        root,
        name: "Alpha Company",
        avatar: "https://github.com/alpha.png?size=96",
        listed: true,
        unread: 0,
        skills: [
          {
            path,
            name: "Check delivery",
            description: "Checks: that no way is billed twice.",
          },
          {
            path: `${root}/.agents/skills/plain/SKILL.md`,
            name: "plain",
            description: "In two lines",
          },
        ],
      });
      expect((await (await open(path)).json()) as SkillAnswer).toMatchObject({
        kind: "skill",
        home: { kind: "organization", name: "Alpha Company" },
        skill: { path, name: "Check delivery" },
        text: [
          { tag: "h2", children: ["Steps"] },
          { tag: "ol", children: [{ tag: "li", children: ["Read it."] }] },
        ],
      });
      for (const other of [
        `${root}/workspace/web/.agents/skills/inner/SKILL.md`,
        ".agents/skills/outer/SKILL.md",
      ])
        expect((await open(other)).status).toBe(404);
      expect((await get("/api/skills", "POST")).status).toBe(405);

      // A Launchpad that serves no screens has no such routes.
      const app = await startLaunchpad(folder);
      try {
        const session = new URL(app.url);
        const status = async (token: string) =>
          (
            await fetch(new URL("/api/skills", session), {
              headers: { Authorization: `Bearer ${token}` },
            })
          ).status;
        expect(await status("other")).toBe(403);
        expect(await status(session.hash.slice(1))).toBe(404);
      } finally {
        await app.close();
      }
    });
  },
);

posixTest(
  "an Organization without a skill is listed, one that GitHub refused says nothing",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = "organizations/alpha_GEN3";
      const { list } = routes(folder);
      // A directory that is bound to no Organization on GitHub is not.
      expect(
        (await list()).map(({ root, listed, skills }) => [
          root,
          listed,
          skills.length,
        ]),
      ).toEqual([
        [alpha, true, 0],
        ["organizations/beta", true, 0],
        ["organizations/delta", true, 0],
      ]);
      await skill(join(folder, alpha), "whole", document("For everybody."));
      const after = async (answer: Partial<SyncEntry>) => {
        const { list, open, writes } = routes(
          folder,
          undefined,
          refusedCheckouts([
            {
              organization: "alpha",
              root: alpha,
              path: ".",
              kind: "root",
              branch: "main",
              at: "2026-12-27T00:00:00.000Z",
              result: "current",
              ...answer,
            },
          ]),
        );
        return [
          (await list()).filter(({ root }) => root === alpha).length,
          (await open(`${alpha}/.agents/skills/whole/SKILL.md`)).status,
          (await writes(alpha)).status,
        ];
      };
      const there = [1, 200, 200];
      const gone = [0, 404, 404];
      expect(await after({})).toEqual(there);
      expect(await after({ result: "denied" })).toEqual(gone);
      // No answer is no refusal: an outage of GitHub says this of a root.
      expect(
        await after({ result: "unavailable", reason: "owner-unverified" }),
      ).toEqual(there);
      // A later run that never asked GitHub again changes nothing on it.
      expect(await after({ result: "unavailable", unreadable: true })).toEqual(
        gone,
      );
    });
  },
);

posixTest(
  "who may change the skills is GitHub's answer for an Organization, and what is not known is no",
  async () => {
    await folderFixture(async (folder) => {
      await writePersonalspaceModule(folder, "ada", "ada", { id: "notes" });
      const alpha = "organizations/alpha_GEN3";
      const asked: string[] = [];
      const write = async (root: string, answer: () => Promise<boolean>) =>
        (
          await routes(folder, heldBy("ada"), undefined, (of) => {
            asked.push(of);
            return answer();
          }).writes(root)
        ).json();
      const said = (write: boolean) => ({ kind: "skills-write", write });
      expect(await write(alpha, async () => true)).toEqual(said(true));
      expect(await write(alpha, async () => false)).toEqual(said(false));
      expect(await write(alpha, () => Promise.reject(new Error()))).toEqual(
        said(false),
      );
      expect(asked).toEqual([alpha, alpha, alpha]);
      // The person's own need nobody's answer, and no other place has any.
      expect(await write("personalspace/ada", async () => false)).toEqual(
        said(true),
      );
      expect(await write(`${alpha}/workspace/web`, async () => true)).toEqual({
        error: "not-found",
      });
      expect(asked).toHaveLength(3);
    });
  },
);

posixTest(
  "a skill that cannot be read is counted and spoils no other one, and no link is followed",
  async () => {
    await folderFixture(async (folder) => {
      const at = "organizations/alpha_GEN3";
      const alpha = join(folder, at);
      const outside = join(folder, "outside");
      await skill(outside, "secret", document("From elsewhere."));
      await skill(alpha, "good", document("Works."));
      const unread = {
        "no-head": "# Only a text\n",
        "bad-yaml": "---\nname: x\ndescription: Use when: this\n---\n",
        "no-description": "---\nname: x\n---\n",
        "a-list": "---\n- a\n---\n",
        // Fewer characters than bytes.
        "long-head": document("ž".repeat(5_000)),
        "too-large": `${document("Large.")}${"x".repeat(skillBytesMax)}`,
        "not-text": new Uint8Array([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0xfe]),
      };
      for (const [id, text] of Object.entries(unread))
        await skill(alpha, id, text);
      const secret = join(outside, ".agents/skills/secret");
      await symlink(secret, join(alpha, ".agents/skills/linked"));
      await mkdir(join(alpha, ".agents/skills/linked-file"));
      await symlink(
        join(secret, "SKILL.md"),
        join(alpha, ".agents/skills/linked-file/SKILL.md"),
      );

      const { list, open } = routes(folder);
      const groups = await list();
      expect(groups[0]?.skills.map(({ description }) => description)).toEqual([
        "Works.",
      ]);
      expect(groups[0]?.unread).toBe(Object.keys(unread).length + 2);

      for (const path of [
        `${at}/.agents/skills/linked/SKILL.md`,
        `${at}/.agents/skills/linked-file/SKILL.md`,
        `${at}/.agents/skills/too-large/SKILL.md`,
        // Files that are there, but are no skill of any home.
        "outside/.agents/skills/secret/SKILL.md",
        `${at}/../../outside/.agents/skills/secret/SKILL.md`,
        `${at}/.agents/skills/../skills/good/SKILL.md`,
        `${at}/workspace/web/lazurio.module.json`,
        join(outside, ".agents/skills/secret/SKILL.md"),
        "AGENTS.md",
        "",
      ])
        expect([path, (await open(path)).status]).toEqual([path, 404]);
      expect((await open(`${at}/.agents/skills/good/SKILL.md`)).status).toBe(
        200,
      );

      // Where the whole directory is a link nothing is known of it.
      await rename(join(alpha, ".agents"), join(folder, "kept"));
      await symlink(join(outside, ".agents"), join(alpha, ".agents"));
      expect((await list())[0]).toMatchObject({ listed: false, skills: [] });
      expect((await open(`${at}/.agents/skills/secret/SKILL.md`)).status).toBe(
        404,
      );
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
        (await routes(folder, holder).list())
          .filter(({ kind }) => kind === "personal")
          .map(({ root }) => root);
      expect(await roots()).toEqual([]);
      expect(await roots(heldBy("ada"))).toEqual(["personalspace/ada"]);
      const path = "personalspace/ada/.agents/skills/mine/SKILL.md";
      expect((await routes(folder).open(path)).status).toBe(404);
      expect((await routes(folder, heldBy("ada")).open(path)).status).toBe(200);
    });
  },
);

posixTest(
  "a home lists a bounded number of skills, says how many are left, and opens only what it lists",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = "organizations/alpha_GEN3";
      const id = (index: number) => `s${String(index).padStart(3, "0")}`;
      for (let index = 0; index < skillsMax + 3; index += 1)
        await skill(join(folder, alpha), id(index), document("One of many."));
      const { list, open } = routes(folder);
      const [group] = await list();
      expect(group?.skills.length).toBe(skillsMax);
      expect(group?.unread).toBe(3);
      const status = async (index: number) =>
        (await open(`${alpha}/.agents/skills/${id(index)}/SKILL.md`)).status;
      expect(await status(skillsMax - 1)).toBe(200);
      expect(await status(skillsMax)).toBe(404);
    });
  },
);

posixTest(
  "only the queries of the routes are taken, and a Folder without Organizations has no skills",
  async () => {
    await folderFixture(async (folder) => {
      await rename(join(folder, "organizations"), join(folder, "elsewhere"));
      const { get, list } = routes(folder);
      expect(await list()).toEqual([]);
      for (const path of [
        "/api/skills?path=x",
        "/api/skills/document",
        "/api/skills/document?file=x",
        "/api/skills/document?path=a&path=b",
        "/api/skills/write",
        "/api/skills/write?path=x",
      ])
        expect((await get(path)).status).toBe(400);
    });
  },
);
