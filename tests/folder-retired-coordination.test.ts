import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runCli } from "../src/cli";
import { initializeFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { parseFolderProfile } from "../src/folder/profile";
import { instructionTemplateRevision } from "../src/folder/render";
import {
  initializeMachineFolder,
  parseMachineArguments,
  refreshMachineFolder,
} from "../src/machine/cli";
import { recordedRevisions, renderedBy } from "./fixtures/folder-refresh";
import { binding } from "./fixtures/machine-bindings";
import personal from "./fixtures/machine-context-personal.json";

// The profile had a `coordination` axis until base-instructions-226. Folders
// in use still record it, and the updater of an older release still passes it
// on the command line: both are accepted and dropped, so the Folder is only
// rendered again.

const modes = ["direct", "coordinator"] as const;
const rule = "Start no new Chats (threads) unless the user explicitly asks";
const profile = {
  os: executionOs(process.platform),
  access: "local",
  purpose: "human",
  locale: "en",
  detail: "technical",
} as const;

const recorded = async (folder: string) =>
  JSON.parse(
    await readFile(join(folder, ".lazurio", "preferences.json"), "utf8"),
  );

/** The Folder as the last release with the choice left it. */
async function withCoordination(folder: string, mode: string) {
  await renderedBy(folder, "base-instructions-224");
  const preferences = await recorded(folder);
  await writeFile(
    join(folder, ".lazurio", "preferences.json"),
    JSON.stringify({
      ...preferences,
      profile: { ...preferences.profile, coordination: mode },
    }),
  );
}

async function inTemporary(run: (folder: string) => Promise<void>) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "retired-")));
  try {
    await run(join(parent, "Lazurio"));
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
}

async function expectRenderedAgain(folder: string) {
  expect(await recordedRevisions(folder)).toEqual({
    template: instructionTemplateRevision,
    revision: 2,
  });
  expect((await recorded(folder)).profile).not.toHaveProperty("coordination");
  const agents = await readFile(join(folder, "AGENTS.md"), "utf8");
  expect(agents).toContain(rule);
  expect(agents).not.toContain('"coordination"');
}

test("a recorded coordination is read and dropped; any other extra field is still refused", () => {
  for (const coordination of modes)
    expect(parseFolderProfile({ ...profile, coordination })).toEqual(profile);
  expect(() => parseFolderProfile({ ...profile, collaboration: "x" })).toThrow(
    "Unknown Folder profile field",
  );
});

for (const mode of modes)
  test.skipIf(process.platform === "win32")(
    `a workstation Folder that records ${mode} is refreshed by an older updater's command`,
    () =>
      inTemporary(async (folder) => {
        await initializeFolder(folder, profile);
        await withCoordination(folder, mode);
        const log = console.log;
        const lines: string[] = [];
        console.log = (line: unknown) => void lines.push(String(line));
        // The command looks at the installation under HOME, never at the
        // runner's own.
        const home = process.env.HOME;
        process.env.HOME = dirname(folder);
        try {
          expect(
            await runCli([
              "profile-update",
              "--folder",
              folder,
              "--expected-revision",
              "1",
              "--access",
              "local",
              "--purpose",
              "human",
              "--locale",
              "en",
              "--detail",
              "technical",
              "--coordination",
              mode,
            ]),
          ).toBe(0);
        } finally {
          console.log = log;
          if (home === undefined) delete process.env.HOME;
          else process.env.HOME = home;
        }
        expect(JSON.parse(lines.join(""))).toEqual({
          kind: "updated",
          revision: 2,
        });
        await expectRenderedAgain(folder);
      }),
  );

test.skipIf(process.platform === "win32")(
  "a hosted Folder that records coordination is refreshed from its unchanged handover",
  () =>
    inTemporary(async (folder) => {
      await mkdir(folder, { mode: 0o700 });
      await mkdir(join(folder, "organizations"), { mode: 0o700 });
      await mkdir(join(folder, "personalspace"), { mode: 0o700 });
      await initializeMachineFolder(folder, binding(personal), {
        preset: undefined,
        locale: undefined,
        detail: undefined,
      });
      await withCoordination(folder, "coordinator");
      // The first look of a re-run adopts it as it is.
      expect(
        await initializeMachineFolder(folder, binding(personal), {
          preset: undefined,
          locale: undefined,
          detail: undefined,
        }),
      ).toMatchObject({ code: 0, result: { kind: "already-adopted" } });
      expect(await refreshMachineFolder(folder, binding(personal))).toEqual({
        code: 0,
        result: { kind: "refreshed", revision: 2 },
      });
      await expectRenderedAgain(folder);
      // Once is enough: nothing asks for another round.
      expect(await refreshMachineFolder(folder, binding(personal))).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
    }),
);

test("machine folder-init has no coordination option", () => {
  expect(() =>
    parseMachineArguments(["folder-init", "--coordination", "direct"]),
  ).toThrow("Unknown or malformed");
});
