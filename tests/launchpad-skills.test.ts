import { expect, test } from "bun:test";
import { readFile, rename, symlink } from "node:fs/promises";
import { join } from "node:path";
import { refusedCheckouts, type SyncEntry } from "../src/content/sync-record";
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
// 2026-12-27), over a real Folder: what it holds, what one broken skill, a
// link or a lost access does to it, and that a document is opened only by a
// path of the list. Whom and where the Launchpad answers at all is in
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
) {
  const made = createSkillsRoutes({
    folder,
    catalog: () => readFolderCatalog(folder, holder),
    refused: async () => refused,
    holder,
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
      const { get, open } = routes(folder);
      const response = await get("/api/skills");
      expect(response.status).toBe(200);
      const text = await response.text();
      // Never where the Folder is.
      expect(text).not.toContain(folder);
      const { groups } = JSON.parse(text) as SkillsAnswer;
      // The Organization first, then its module; `docs` has none.
      expect(groups.map(({ kind, root, name }) => [kind, root, name])).toEqual([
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

      const opened = async (which: string) =>
        (await (await open(which)).json()) as SkillAnswer;
      expect(await opened(path)).toMatchObject({
        kind: "skill",
        home: { kind: "module", name: "web" },
        skill: { path, name: "Check delivery" },
        managed: false,
        text: [
          { tag: "h2", children: ["Steps"] },
          { tag: "ol", children: [{ tag: "li", children: ["Read it."] }] },
        ],
      });
      // What Lazurio writes says so, and its note for whoever opens the file
      // is not in the text. Another comment there would be.
      const own = ".agents/skills/ui-craft/SKILL.md";
      const said = async () => JSON.stringify((await opened(own)).text);
      expect((await opened(own)).managed).toBe(true);
      expect(await readFile(join(folder, own), "utf8")).toContain("<!-- ");
      expect(await said()).not.toContain("<!-- ");
      const other = "<!-- base-instructions-1; Read this first. -->";
      await skill(folder, "ui-craft", document("Edited.") + `\n${other}\n`);
      expect(await said()).toContain(other);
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
  "a checkout that GitHub refused says nothing, nor does a module without its Organization",
  async () => {
    await folderFixture(async (folder) => {
      const alpha = "organizations/alpha_GEN3";
      const web = `${alpha}/workspace/web`;
      await skill(join(folder, alpha), "whole", document("For everybody."));
      await skill(join(folder, web), "delivery", document("Of the module."));
      const last = (path: string, answer: Partial<SyncEntry>): SyncEntry => ({
        organization: "alpha",
        root: alpha,
        path,
        kind: path === "." ? "root" : "module",
        branch: "main",
        at: "2026-12-27T00:00:00.000Z",
        result: "current",
        ...answer,
      });
      const after = async (...record: readonly SyncEntry[]) => {
        const { list, open } = routes(
          folder,
          undefined,
          refusedCheckouts(record),
        );
        return {
          roots: (await list()).map(({ root }) => root),
          module: (await open(`${web}/.agents/skills/delivery/SKILL.md`))
            .status,
        };
      };
      expect(await after(last(".", {}), last("workspace/web", {}))).toEqual({
        roots: [alpha, web, ""],
        module: 200,
      });
      expect(
        await after(last(".", {}), last("workspace/web", { result: "denied" })),
      ).toEqual({ roots: [alpha, ""], module: 404 });
      // Unsaved work holds the checkout up before git asks for it; GitHub
      // itself was asked, and said that the access ended.
      expect(
        await after(
          last(".", {}),
          last("workspace/web", {
            result: "blocked",
            reason: "dirty",
            removal: {
              since: "2026-12-27T00:00:00.000Z",
              viewer: 1,
              repository: "alpha/web",
            },
          }),
        ),
      ).toEqual({ roots: [alpha, ""], module: 404 });
      // No answer is no refusal: an outage of GitHub says this of a root.
      expect(
        await after(
          last(".", { result: "unavailable", reason: "owner-unverified" }),
        ),
      ).toEqual({ roots: [alpha, web, ""], module: 200 });
      // A later run that never asked GitHub again changes nothing on it.
      expect(
        await after(
          last(".", { result: "unavailable", unreadable: true }),
          last("workspace/web", {}),
        ),
      ).toEqual({ roots: [""], module: 404 });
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
        // Fewer characters than bytes.
        "long-head": document("ž".repeat(5_000)),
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
