import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runFolderInstructionsCommand } from "../src/folder/instructions-cli";
import {
  type InstructionRole,
  joinedInstructions,
  maxOwnInstructionsBytes,
  parseOwnInstructionsEdit,
} from "../src/folder/own-instructions";
import { renderOutputs } from "../src/folder/preview";
import { visitorsOf } from "../src/folder/render";
import { parseFolderPreferences } from "../src/folder/state";
import { folderStateRefusal } from "../src/folder/state-error";
import {
  resumeProfileUpdate,
  updateOwnInstructions,
  updateProfile,
} from "../src/folder/update-profile";
import {
  initializeMachineFolder,
  refreshMachineFolder,
} from "../src/machine/cli";
import { compositions } from "./fixtures/folder-compositions";
import { renderedBy } from "./fixtures/folder-refresh";
import { binding, entries } from "./fixtures/machine-bindings";
import personal from "./fixtures/machine-context-personal.json";

// Lazurio/LazurioPlatform#1710: a thread's role is the folder it starts in,
// `~/Lazurio` for the threads of Lazurio Chat and `~/Buddy` for Buddy. The
// person's own instructions are one text for both and, beside it, one for
// each role, which the other role's AGENTS.md never holds. Everything here
// goes through the command and the one change path, over a temporary home.

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
const posix = test.skipIf(process.platform === "win32");
const locales = ["cs", "en"] as const;
const heading = {
  cs: "## Vlastní pokyny uživatele",
  en: "## The user's own instructions",
} as const;
const both = "BOTH: answer with the outcome first.";
const only = {
  chat: "CHAT: open a draft pull request at once.",
  buddy: "BUDDY: call me by my first name.",
} as const satisfies Record<InstructionRole, string>;

const choices = (locale: "cs" | "en") => ({
  preset: undefined,
  locale,
  detail: undefined,
  coordination: undefined,
});

/** A Personal Environment, with Buddy's folder beside the Lazurio Folder
 * unless `buddy` is false. */
async function home(locale: "cs" | "en" = "cs", buddy = true) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "role-own-")));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o700 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const plain = binding({ ...personal, entry: entries.personal });
  const machine: typeof plain = buddy
    ? {
        ...plain,
        entry: {
          ...(plain.entry as NonNullable<typeof plain.entry>),
          buddyFolder: join(parent, "Buddy"),
          buddyProfile: "buddy",
        },
      }
    : plain;
  expect(
    (await initializeMachineFolder(folder, machine, choices(locale))).code,
  ).toBe(0);
  const run = async (...args: string[]) => {
    const output = await runFolderInstructionsCommand([
      "instructions",
      ...args,
      "--folder",
      folder,
    ]);
    return { ...output, stdout: output.stdout ?? "" };
  };
  const statePath = join(folder, ".lazurio", "preferences.json");
  return {
    folder,
    machine,
    run,
    json: async (...args: string[]) => {
      const { code, stdout } = await run(...args, "--json");
      return { code, result: JSON.parse(stdout) };
    },
    stored: () => readFile(statePath, "utf8"),
    state: async () => JSON.parse(await readFile(statePath, "utf8")),
    agents: {
      chat: () => readFile(join(folder, "AGENTS.md"), "utf8"),
      buddy: () => readFile(join(parent, "Buddy", "AGENTS.md"), "utf8"),
    },
  };
}

posix(
  "the first lines of each folder's AGENTS.md name its role and only its own, before the voice, in both languages",
  async () => {
    const says = {
      cs: {
        chat: "Vlákno v této složce je vlákno Lazurio Chatu: jsi agent, pracovník uživatele.",
        buddy: "Vlákno v této složce je Buddy, parťák uživatele.",
        voice: "## Tón komunikace",
      },
      en: {
        chat: "A thread in this folder is a Lazurio Chat thread: you are an agent, the user's worker.",
        buddy: "A thread in this folder is Buddy, the user's partner.",
        voice: "## Communication voice",
      },
    } as const;
    for (const locale of locales) {
      const f = await home(locale);
      const words = says[locale];
      for (const [role, other] of [
        ["chat", "buddy"],
        ["buddy", "chat"],
      ] as const) {
        const agents = await f.agents[role]();
        const at = agents.indexOf(words[role]);
        expect(at).toBeGreaterThan(0);
        expect(at).toBeLessThan(700);
        expect(agents.indexOf(words.voice)).toBeGreaterThan(at);
        expect(agents).not.toContain(words[other]);
      }
      // Buddy stays the person's representative and coordinator (0089, 0180).
      expect(await f.agents.buddy()).toContain(
        locale === "cs" ? "osobní zástupce" : "personal representative",
      );
      // The person's private harness files are theirs: nothing claims that
      // they are loaded beside Buddy's.
      for (const path of ["~/.claude/CLAUDE.md", "~/.codex/AGENTS.md"])
        expect(await f.agents.buddy()).not.toContain(path);
    }
  },
  60_000,
);

test("the Folder's AGENTS.md calls its agent the user's worker only where the agent is one: not among the bots of an Environment with automations, not for the visitors of a public one", () => {
  const sentence = {
    cs: "agent, pracovník uživatele",
    en: "an agent, the user's worker",
  } as const;
  const seen = { worker: 0, automations: 0, visitors: 0 };
  for (const composition of compositions()) {
    const kind =
      composition.preset === "hosted-organization-steward"
        ? "automations"
        : visitorsOf(composition.machine) !== null
          ? "visitors"
          : "worker";
    seen[kind] += 1;
    expect(
      renderOutputs(composition)["AGENTS.md"]?.includes(
        sentence[composition.profile.locale],
      ),
    ).toBe(kind === "worker");
  }
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(0);
});

posix(
  "a line for one role is in that role's AGENTS.md alone, the shared one in both, and it survives a refresh, in both languages",
  async () => {
    for (const locale of locales) {
      const f = await home(locale);
      expect((await f.run("add", both)).code).toBe(0);
      expect((await f.run("add", only.buddy, "--for", "buddy")).code).toBe(0);
      // Buddy's text changes no byte of the Lazurio Folder's file.
      const chatBefore = await f.agents.chat();
      expect(chatBefore).not.toContain("BUDDY:");
      expect((await f.run("add", only.chat, "--for", "chat")).code).toBe(0);
      const check = async () => {
        const chat = await f.agents.chat();
        const buddy = await f.agents.buddy();
        expect(chat).toContain(`\`\`\`text\n${both}\n${only.chat}\n\`\`\``);
        expect(buddy).toContain(`\`\`\`text\n${both}\n${only.buddy}\n\`\`\``);
        expect(chat).not.toContain("BUDDY:");
        expect(buddy).not.toContain("CHAT:");
        for (const agents of [chat, buddy]) {
          // One section, right behind the voice, where a harness that reads
          // about 24 kB of the file still has it.
          expect(agents.split(heading[locale])).toHaveLength(2);
          expect(
            Buffer.byteLength(agents.slice(0, agents.indexOf(both))),
          ).toBeLessThan(8 * 1024);
        }
      };
      await check();
      // The refresh `lazurio update` runs finds nothing to do.
      expect(
        (await refreshMachineFolder(f.folder, f.machine)).result,
      ).toMatchObject({ kind: "unchanged" });
      await check();
      // Removing one role's text leaves the other two as they were.
      expect((await f.run("clear", "--for", "buddy")).code).toBe(0);
      expect(await f.agents.buddy()).toContain(`\`\`\`text\n${both}\n\`\`\``);
      expect(await f.agents.chat()).toContain(only.chat);
      const { roleInstructions, customInstructions } = await f.state();
      expect(customInstructions).toBe(both);
      expect(roleInstructions).toEqual({
        chat: { text: only.chat },
        buddy: { text: "", undone: [only.buddy] },
      });
    }
  },
  60_000,
);

posix(
  "a Folder of the release before keeps its shared text and undone lines byte for byte through the update, and gets no key it did not need",
  async () => {
    for (const locale of locales) {
      const f = await home(locale);
      await f.run("add", "Left before the update.");
      await f.run("set", "--text", both);
      const before = await f.state();
      expect(before).not.toHaveProperty("roleInstructions");
      expect(before.undoneOwnInstructions).toEqual(["Left before the update."]);
      // As base-instructions-215 rendered and recorded it.
      await renderedBy(f.folder, "base-instructions-215");
      expect((await refreshMachineFolder(f.folder, f.machine)).code).toBe(0);
      const after = await f.state();
      expect({ ...after, revision: before.revision }).toEqual(before);
      expect(Object.keys(after)).toEqual(Object.keys(before));
      expect(await f.agents.chat()).toContain(both);
      expect(await f.agents.buddy()).toContain(both);
      expect((await f.json("show")).result.text).toBe(both);
      // And the first text for a role adds the key, nothing else.
      await f.run("add", only.buddy, "--for", "buddy");
      const { roleInstructions, ...rest } = await f.state();
      expect(roleInstructions).toEqual({ buddy: { text: only.buddy } });
      expect({ ...rest, revision: before.revision }).toEqual(before);
      // Later profile changes carry it.
      const current = await f.state();
      expect(
        (
          await updateProfile(f.folder, current.revision, {
            profile: { ...current.profile, detail: "technical" },
          })
        ).kind,
      ).toBe("updated");
      expect((await f.state()).roleInstructions).toEqual(roleInstructions);
      expect(await f.agents.buddy()).toContain(only.buddy);
    }
  },
  60_000,
);

posix(
  "show speaks about the shared text, names the roles' texts beside it, and with --for about one role",
  async () => {
    const f = await home();
    await f.run("set", "--text", both);
    await f.run("set", "--text", only.buddy, "--for", "buddy");
    const size = Buffer.byteLength(both);
    const own = Buffer.byteLength(only.buddy);
    const total = size + 1 + own;
    const revision = (await f.state()).revision;
    expect(await f.json("show")).toEqual({
      code: 0,
      result: {
        kind: "own-instructions",
        revision,
        allowed: true,
        text: both,
        bytes: size,
        maxBytes: maxOwnInstructionsBytes,
        messageApproval: true,
        rolesAllowed: true,
        roles: {
          chat: { text: "", bytes: 0, totalBytes: size },
          buddy: { text: only.buddy, bytes: own, totalBytes: total },
        },
      },
    });
    expect((await f.run("show")).stdout).toBe(
      `Buddy i Chaty (${size} z 4096 bajtů), revize Folderu ${revision}:\n${both}\n\nJen Buddy (${own} bajtů, se společnými pokyny ${total} z 4096), revize Folderu ${revision}:\n${only.buddy}`,
    );
    expect(await f.json("show", "--for", "buddy")).toEqual({
      code: 0,
      result: {
        kind: "own-instructions",
        revision,
        for: "buddy",
        allowed: true,
        text: only.buddy,
        bytes: own,
        totalBytes: total,
        maxBytes: maxOwnInstructionsBytes,
      },
    });
    expect((await f.run("show", "--for", "chat")).stdout).toBe(
      `Jen Chaty: žádné. Revize Folderu ${revision}.`,
    );
    expect(
      (await f.run("set", "--text", only.buddy, "--for", "buddy")).stdout,
    ).toBe("Beze změny: pokyny jen pro Buddyho už takto znějí.");
    const english = await home("en");
    expect((await english.run("show")).stdout).toStartWith("Buddy and Chats:");
    expect((await english.run("show", "--for", "chat")).stdout).toStartWith(
      "Chats only:",
    );
    expect((await english.run("show", "--for", "buddy")).stdout).toStartWith(
      "Buddy only:",
    );
    // A role is one of the two; everything else is a usage error.
    for (const role of ["Buddy", "agent", ""])
      expect((await f.run("show", "--for", role)).code).toBe(2);
    expect(() =>
      parseOwnInstructionsEdit({ text: "x", for: "agent" }),
    ).toThrow();
  },
  30_000,
);

posix(
  "a line that left one of the texts does not come back through another on an agent's own, only on the user's word",
  async () => {
    const f = await home("en");
    await f.run("add", only.buddy, "--for", "buddy");
    await f.run("clear", "--for", "buddy");
    await f.run("add", "Left the shared text.");
    await f.run("clear");
    const before = await f.stored();
    for (const [line, target] of [
      [only.buddy, ["--for", "buddy"]],
      [only.buddy, []],
      [only.buddy, ["--for", "chat"]],
      ["Left the shared text.", ["--for", "buddy"]],
      ["Left the shared text.", []],
    ] as const)
      expect(await f.json("add", line, ...target)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "line-undone" },
      });
    expect(await f.stored()).toBe(before);
    expect(
      (await f.run("add", only.buddy, "--for", "buddy", "--on-users-word"))
        .stdout,
    ).toContain("The line only for Buddy is saved");
    // Written back, the line leaves the list, and the empty record its key.
    expect((await f.state()).roleInstructions).toEqual({
      buddy: { text: only.buddy },
    });
  },
  30_000,
);

posix(
  "the shared text and a role's take 4096 bytes together, whichever of them grows, and a refusal writes nothing",
  async () => {
    const f = await home();
    const shared = "s".repeat(3000);
    expect((await f.run("set", "--text", shared)).code).toBe(0);
    // The line end between the two counts as rendered.
    const fits = "b".repeat(maxOwnInstructionsBytes - 3000 - 1);
    expect(
      (await f.json("set", "--text", fits, "--for", "buddy")).result,
    ).toMatchObject({
      kind: "updated",
      bytes: fits.length,
      totalBytes: maxOwnInstructionsBytes,
    });
    expect(await f.agents.buddy()).toContain(`${shared}\n${fits}`);
    const stored = await f.stored();
    expect(await f.json("set", "--text", `${fits}b`, "--for", "buddy")).toEqual(
      {
        code: 2,
        result: {
          kind: "blocked",
          reason: "role-instructions-too-large",
          role: "buddy",
          bytes: maxOwnInstructionsBytes + 1,
          maxBytes: maxOwnInstructionsBytes,
        },
      },
    );
    const grown = await f.run("add", "ř");
    expect(grown.code).toBe(2);
    expect(grown.stdout).toBe(
      "Neuloženo: Společné pokyny a pokyny jen pro Buddyho mají dohromady 4099 bajtů a smí mít nejvýš 4096. Jeden z těch textů musí být kratší.",
    );
    expect(await f.stored()).toBe(stored);
    // The other role has its own room beside the same shared text.
    expect(
      (await f.run("set", "--text", "c".repeat(1000), "--for", "chat")).code,
    ).toBe(0);
    // A stored state over the bound is a refusal that names the field.
    const state = JSON.parse(stored);
    let refusal: unknown;
    try {
      parseFolderPreferences({
        ...state,
        roleInstructions: { buddy: { text: `SECRET${fits}` } },
      });
    } catch (error) {
      refusal = error;
    }
    expect(folderStateRefusal(refusal)).toMatchObject({
      condition: "invalid",
      field: "roleInstructions",
    });
    expect(JSON.stringify(folderStateRefusal(refusal))).not.toContain("SECRET");
  },
  30_000,
);

posix(
  "the longest texts beside the default voice keep both files within 32 KiB, and a role's text counts in the budget it shares with a custom voice",
  async () => {
    const f = await home();
    const half = "x".repeat(2047);
    await f.run("set", "--text", half);
    for (const role of ["chat", "buddy"] as const) {
      expect(
        (await f.run("set", "--text", `${half}y`, "--for", role)).code,
      ).toBe(0);
      expect(Buffer.byteLength(await f.agents[role]())).toBeLessThanOrEqual(
        32 * 1024,
      );
    }
    // 4096 bytes of instructions leave a custom voice less than 6 KiB.
    const { revision, profile } = await f.state();
    expect(
      await updateProfile(f.folder, revision, {
        profile,
        voice: { locale: "cs", text: "v".repeat(6000) },
      }),
    ).toMatchObject({ kind: "blocked", reason: "person-text-too-large" });
  },
  30_000,
);

posix(
  "without Buddy's folder there is one role: a text for one is refused by name and nothing changes",
  async () => {
    const f = await home("cs", false);
    await f.run("add", both);
    const before = await f.stored();
    for (const role of ["chat", "buddy"])
      expect(await f.json("add", "x", "--for", role)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "role-instructions-unavailable" },
      });
    expect(await f.stored()).toBe(before);
    expect((await f.json("show")).result).not.toHaveProperty("roles");
    expect((await f.run("show", "--for", "buddy")).stdout).toContain(
      "Buddy v tomto Prostředí nemá vlastní složku",
    );
  },
  30_000,
);

posix(
  "a role's text saved before Buddy's folder went away is kept, can be removed and not changed",
  async () => {
    const f = await home();
    await f.run("add", only.buddy, "--for", "buddy");
    await f.run("add", only.chat, "--for", "chat");
    const state = await f.state();
    const { buddyFolder: _f, buddyProfile: _p, ...entry } = state.machine.entry;
    const without = { ...f.machine, entry };
    expect((await refreshMachineFolder(f.folder, without)).code).toBe(0);
    expect((await f.state()).roleInstructions).toEqual(state.roleInstructions);
    expect((await f.run("show", "--for", "buddy")).stdout).toContain(
      "lazurio folder instructions clear --for buddy",
    );
    // The shared show names the remnants too, and says that nobody gets them.
    const agents = await f.agents.chat();
    const shown = (await f.run("show")).stdout;
    for (const role of ["buddy", "chat"] as const) {
      expect(agents).not.toContain(only[role]);
      expect(shown).toContain(only[role]);
      expect(shown).toContain(
        `Uložený text se nevykresluje; odstraní ho \`lazurio folder instructions clear --for ${role}\`.`,
      );
    }
    expect((await f.json("show")).result.rolesAllowed).toBe(false);
    expect(
      (await f.json("set", "--text", "Other.", "--for", "buddy")).result.reason,
    ).toBe("role-instructions-unavailable");
    expect((await f.run("clear", "--for", "buddy")).code).toBe(0);
    expect((await f.json("show", "--for", "buddy")).result.text).toBe("");
    expect((await f.run("clear", "--for", "chat")).code).toBe(0);
    expect((await f.run("show")).stdout).not.toContain("clear --for");
  },
  30_000,
);

posix(
  "an interrupted save of a role's text resumes to that text in that role's file alone",
  async () => {
    const f = await home();
    const { revision } = await f.state();
    await expect(
      updateOwnInstructions(
        f.folder,
        revision,
        { text: only.buddy, for: "buddy" },
        async (step) => {
          if (step === "prepared") throw new Error("simulated stop");
        },
      ),
    ).rejects.toThrow("simulated stop");
    await resumeProfileUpdate(f.folder, revision + 1);
    expect((await f.state()).roleInstructions).toEqual({
      buddy: { text: only.buddy },
    });
    // Buddy's folder follows with the next refresh, which always checks it.
    await refreshMachineFolder(f.folder, f.machine);
    expect(await f.agents.buddy()).toContain(only.buddy);
    expect(await f.agents.chat()).not.toContain(only.buddy);
    // Two saves decided against one revision: the second is stale.
    const at = (await f.state()).revision;
    const saved = await Promise.allSettled(
      (["chat", "buddy"] as const).map((role) =>
        updateOwnInstructions(f.folder, at, { text: "Race.", for: role }),
      ),
    );
    expect(
      saved.filter(
        (one) => one.status === "fulfilled" && one.value.kind === "updated",
      ),
    ).toHaveLength(1);
  },
  30_000,
);

test("the shared text and a role's join with one line end, and a text alone stays as it is", () => {
  expect(joinedInstructions("a", "b")).toBe("a\nb");
  expect(joinedInstructions("a\n", "b")).toBe("a\nb");
  expect(joinedInstructions("a\r\n", "b")).toBe("a\r\nb");
  expect(joinedInstructions("", "b")).toBe("b");
  expect(joinedInstructions("a\n", "")).toBe("a\n");
});
