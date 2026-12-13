import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  appendFile,
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPreparation } from "../src/folder/apply-preparation";
import {
  foreignEntriesText,
  readHostedFolderForeignEntries,
  unshownEntry,
} from "../src/folder/foreign-entries";
import {
  FolderAdoptionError,
  foreignTopLevelEntries,
} from "../src/folder/handover-layout";
import {
  outputPaths,
  recordedOutputEntries,
  recordedOutputPaths,
} from "../src/folder/outputs";
import { renderOutputs } from "../src/folder/preview";
import { instructionTemplateRevision } from "../src/folder/render";
import {
  refreshFolder,
  resumeProfileUpdate,
  updateOwnInstructions,
  updateProfile,
} from "../src/folder/update-profile";
import {
  initializeMachineFolder,
  refreshMachineFolder,
} from "../src/machine/cli";
import { refreshFolderWhenBehind } from "../src/update/folder-refresh";
import {
  assignments,
  automationAssignment,
  binding,
  handoverEntry,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";

// A personal VM handover before and after Machines re-applied it with one more
// peer: the operator's work VM, reachable from here over SSH, account unknown.
const laptop = {
  name: "example-laptop",
  kind: "client-device",
  zone: "personal",
  organization: null,
  ssh: {
    host: "example-laptop.tailnet.example.invalid",
    user: null,
    direction: "both",
  },
  https: [],
} as const;
const workVm = {
  name: "example-work",
  kind: "workspace-vm",
  zone: "work",
  organization: "example",
  ssh: {
    host: "example-work.tailnet.example.invalid",
    user: null,
    direction: "outbound",
  },
  https: [],
} as const;
const personalHandover = (peers: readonly unknown[], recordedAt?: string) => ({
  ...personal,
  installed: {
    ...personal.installed,
    recorded_at: recordedAt ?? personal.installed.recorded_at,
  },
  relationships: { zone: "personal", peers },
});
const before = binding(personalHandover([laptop]));
const after = binding(personalHandover([laptop, workVm]));
// The same document rewritten by a later apply: only `installed` differs.
const reapplied = binding(
  personalHandover([laptop, workVm], "2026-09-23T00:00:00Z"),
);

const workVmLine = {
  cs: "- `example-work` (pracovní Remote Environment, pracovní zóna, Organizace `example`): SSH odsud na `example-work.tailnet.example.invalid`; bez HTTPS.",
  en: "- `example-work` (work Remote Environment, work zone, Organization `example`): SSH from here to `example-work.tailnet.example.invalid`; no HTTPS.",
} as const;
const noChoices = {
  preset: undefined,
  locale: undefined,
  detail: undefined,
  coordination: undefined,
} as const;

async function setup() {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "folder-refresh-")),
  );
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o700 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await writeFile(join(folder, "personalspace", "keep"), "synthetic work");
  return { parent, folder };
}

// Every generated file and both state files, byte for byte, plus the history.
async function snapshot(folder: string) {
  const files: Record<string, string> = {};
  for (const path of outputPaths)
    files[path] = await readFile(join(folder, path), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return "";
      },
    );
  for (const name of ["preferences.json", "instructions.json"])
    files[name] = await readFile(join(folder, ".lazurio", name), "utf8");
  const history = (await readdir(join(folder, ".lazurio", "history"))).sort();
  return {
    files,
    history,
    state: (await readdir(join(folder, ".lazurio"))).sort(),
  };
}

async function preferences(folder: string) {
  return JSON.parse(
    await readFile(join(folder, ".lazurio", "preferences.json"), "utf8"),
  );
}

for (const locale of ["cs", "en"] as const)
  test.skipIf(process.platform === "win32")(
    `a handover that adds a work VM peer is rendered into the ${locale} manual (AGENTS.md points there); the same handover again is unchanged`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, before, {
          ...noChoices,
          locale,
        });
        const initial = await preferences(folder);
        expect(await readFile(join(folder, "AGENTS.md"), "utf8")).not.toContain(
          "example-work",
        );
        // What v0.1.2 observed: the handover changed, the Folder did not.
        expect(
          await initializeMachineFolder(folder, after, noChoices),
        ).toMatchObject({ code: 0, result: { kind: "already-adopted" } });
        expect(await readFile(join(folder, "AGENTS.md"), "utf8")).not.toContain(
          "example-work",
        );

        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2 },
        });
        // The peers live in the manual only; AGENTS.md points there
        // (Lazurio/LazurioPlatform#755, Matěj 2026-12-06).
        const agents = await readFile(join(folder, "AGENTS.md"), "utf8");
        expect(agents).not.toContain(workVmLine[locale]);
        expect(agents).not.toContain("example-laptop");
        expect(agents).toContain("`manual/this-machine.md`");
        const manual = await readFile(
          join(folder, "manual", "this-machine.md"),
          "utf8",
        );
        expect(manual).toContain(workVmLine[locale]);
        // The recorded choices are kept; only the binding follows the handover.
        const refreshed = await preferences(folder);
        expect(refreshed).toEqual({
          ...initial,
          revision: 2,
          machine: JSON.parse(JSON.stringify(after)),
        });
        expect(await readdir(join(folder, ".lazurio", "history"))).toContain(
          "revision-2",
        );
        expect(
          await readFile(join(folder, "personalspace", "keep"), "utf8"),
        ).toBe("synthetic work");

        // The identical handover: nothing is written, the revision stays, the
        // recorded binding stays.
        const settled = await snapshot(folder);
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
        expect(await snapshot(folder)).toEqual(settled);
        // One that only rewrote `installed` renders the same Folder and is
        // recorded by its digest alone (issue #111).
        expect(await refreshMachineFolder(folder, reapplied)).toEqual({
          code: 0,
          result: {
            kind: "refreshed",
            revision: 3,
            bindingRebound: "handover-digest",
          },
        });
        const rebound = await snapshot(folder);
        for (const path of outputPaths)
          expect(rebound.files[path]).toBe(settled.files[path]);
        expect(await preferences(folder)).toEqual({
          ...refreshed,
          revision: 3,
          machine: JSON.parse(JSON.stringify(reapplied)),
        });

        // The refreshed binding is carried forward by a later profile change.
        const other = locale === "cs" ? "en" : "cs";
        expect(
          await updateProfile(folder, 3, {
            profile: { ...initial.profile, locale: other },
          }),
        ).toEqual({ kind: "updated", revision: 4 });
        expect(
          await readFile(join(folder, "manual", "this-machine.md"), "utf8"),
        ).toContain(workVmLine[other]);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

for (const path of ["AGENTS.md", "manual/this-machine.md"] as const)
  test.skipIf(process.platform === "win32")(
    `an edited ${path} is refused by path and nothing is written`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, before, noChoices);
        await appendFile(join(folder, path), "\nmy own note\n");
        const edited = await snapshot(folder);
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 2,
          result: { kind: "blocked", reason: "drift", path },
        });
        expect(await snapshot(folder)).toEqual(edited);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

test.skipIf(process.platform === "win32")(
  "a removed owned file is refused by path and nothing is written",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      await rm(join(folder, "manual", "roles.md"));
      const state = await readFile(
        join(folder, ".lazurio", "preferences.json"),
        "utf8",
      );
      expect(await refreshMachineFolder(folder, after)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "drift", path: "manual/roles.md" },
      });
      expect(
        await readFile(join(folder, ".lazurio", "preferences.json"), "utf8"),
      ).toBe(state);
      await expect(lstat(join(folder, "manual", "roles.md"))).rejects.toThrow();
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a Machine moved to another host keeps its Folder and follows the new host through the refresh (#759)",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      const moved = binding({
        ...personalHandover([laptop]),
        host: { ...personal.host, estate_id: "another-estate" },
      });
      // The first apply after the move: the Folder stays adopted …
      expect(
        await initializeMachineFolder(folder, moved, noChoices),
      ).toMatchObject({ code: 0, result: { kind: "already-adopted" } });
      // … and the refresh records the new host, as any other handover change.
      expect(await refreshMachineFolder(folder, moved)).toEqual({
        code: 0,
        result: { kind: "refreshed", revision: 2 },
      });
      expect((await preferences(folder)).machine).toEqual(
        JSON.parse(JSON.stringify(moved)),
      );
      expect(await refreshMachineFolder(folder, moved)).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "another Machine's handover is refused, before and under the transaction lock",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      const settled = await snapshot(folder);
      const another = binding({
        ...personalHandover([laptop, workVm]),
        machine: { ...personal.machine, name: "another" },
      });
      await expect(refreshMachineFolder(folder, another)).rejects.toEqual(
        new FolderAdoptionError("binding-changed", ".lazurio"),
      );
      expect(await refreshFolder(folder, another)).toEqual({
        kind: "blocked",
        reason: "binding-changed",
      });
      expect(await snapshot(folder)).toEqual(settled);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a Folder without state is not initialized by a refresh",
  async () => {
    const { parent, folder } = await setup();
    try {
      expect(await refreshMachineFolder(folder, after)).toEqual({
        code: 2,
        result: {
          kind: "blocked",
          reason: "folder-not-initialized",
          next: "Run lazurio machine folder-init first; nothing was created.",
        },
      });
      expect((await readdir(folder)).sort()).toEqual([
        "organizations",
        "personalspace",
      ]);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

// The outputs and the pending journal exactly as an interruption left them.
async function pending(folder: string) {
  const files: Record<string, string> = {};
  for (const path of outputPaths)
    files[path] = await readFile(join(folder, path), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return "";
      },
    );
  const transaction = join(folder, ".lazurio", "transaction");
  const journal = await lstat(transaction).then(
    async () => (await readdir(transaction)).sort(),
    () => null,
  );
  return { files, journal };
}

for (const stop of ["prepared", "applied"] as const)
  test.skipIf(process.platform === "win32")(
    `a refresh interrupted after ${stop} resumes past a foreign top-level entry and leaves it as it was`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, before, noChoices);
        await expect(
          refreshFolder(folder, after, async (step) => {
            if (step === stop) throw new Error("interrupted");
          }),
        ).rejects.toThrow("interrupted");
        const interrupted = await pending(folder);
        expect(interrupted.journal).not.toBeNull();
        // A foreign entry that appeared after the interruption (decision F10's
        // addendum of 2026-11-03): recovery neither stops on it nor touches it.
        await writeFile(join(folder, "foreign-root"), "not ours");
        expect(await resumeProfileUpdate(folder, 2)).toEqual({
          kind: "recovered",
          revision: 2,
        });
        expect(await readFile(join(folder, "foreign-root"), "utf8")).toBe(
          "not ours",
        );
        expect(
          await readFile(join(folder, "manual", "this-machine.md"), "utf8"),
        ).toContain(workVmLine.en);
        expect((await preferences(folder)).machine).toEqual(
          JSON.parse(JSON.stringify(after)),
        );
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

// Root decision 0192, addendum of 2026-10-26 (Machines #948): the operator's
// work VM assigned to them, as Machines writes it to a Platform that reads
// them, with its Environment id, `access` and the host key from the
// Organization's records; and the same peer as Machines writes it below that
// gate. The Platform records the members and carries them; the personal
// Folder's AGENTS.md lists the assigned alias and its manual says it needs no
// confirmation (plan DEV-6676 P2); no other generated file renders them.
const hostKey =
  "AAAAC3NzaC1lZDI1NTE5AAAAIOosFYFA3vTPDE3z8629wlmF0Qecl1enPwpEjCjOsnfj";
const unpinnedVm = { ...workVm, ssh: { ...workVm.ssh, user: "operator" } };
const assignedVm = {
  ...unpinnedVm,
  environment: "example-work.example",
  access: "assigned",
  ssh: {
    ...unpinnedVm.ssh,
    host_keys: [{ type: "ssh-ed25519", key: hostKey }],
  },
};
const pinned = binding(personalHandover([laptop, assignedVm]));
const unpinned = binding(personalHandover([laptop, unpinnedVm]));
// The recorded binding exactly as the state file holds it.
const recordedMachine = async (folder: string) =>
  JSON.stringify((await preferences(folder)).machine);

test.skipIf(process.platform === "win32")(
  "a refresh records an assigned peer's members exactly, a profile change carries them byte for byte, and only AGENTS.md and the manual name the alias",
  async () => {
    const { parent, folder } = await setup();
    const plain = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      await initializeMachineFolder(plain.folder, before, noChoices);
      for (const [target, machine] of [
        [folder, pinned],
        [plain.folder, unpinned],
      ] as const)
        expect(await refreshMachineFolder(target, machine)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2 },
        });
      const state = await readFile(
        join(folder, ".lazurio", "preferences.json"),
        "utf8",
      );
      expect(state).toContain(JSON.stringify(pinned));
      expect(state).toContain(
        `"environment":"example-work.example","access":"assigned"`,
      );
      expect(state).toContain(
        `"direction":"outbound","hostKeys":[{"type":"ssh-ed25519","key":"${hostKey}"}]`,
      );
      // Only AGENTS.md and the manual render them: the alias line and the
      // exception to confirming a peer; every other file is that of the same
      // peer without them.
      const files = (await pending(folder)).files;
      const plainFiles = (await pending(plain.folder)).files;
      expect(files["AGENTS.md"]).toContain("`ssh example-work.example`");
      expect(plainFiles["AGENTS.md"]).not.toContain("example-work.example");
      const rest = (all: typeof files) => ({
        ...all,
        "AGENTS.md": "",
        "manual/this-machine.md": "",
      });
      expect(rest(files)).toEqual(rest(plainFiles));
      // The same handover again is unchanged.
      const settled = await snapshot(folder);
      expect(await refreshMachineFolder(folder, pinned)).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
      expect(await snapshot(folder)).toEqual(settled);
      // One that only rewrote `installed` is recorded by its digest alone
      // (issue #111): the peer's members stay byte for byte.
      const reapplied = binding(
        personalHandover([laptop, assignedVm], "2026-09-23T00:00:00Z"),
      );
      expect(await refreshMachineFolder(folder, reapplied)).toEqual({
        code: 0,
        result: {
          kind: "refreshed",
          revision: 3,
          bindingRebound: "handover-digest",
        },
      });
      expect(await recordedMachine(folder)).toBe(
        JSON.stringify({ ...pinned, contextDigest: reapplied.contextDigest }),
      );
      // A profile change carries the recorded binding forward byte for byte.
      const { profile } = await preferences(folder);
      expect(
        await updateProfile(folder, 3, {
          profile: {
            ...profile,
            locale: profile.locale === "cs" ? "en" : "cs",
          },
        }),
      ).toEqual({ kind: "updated", revision: 4 });
      expect(await recordedMachine(folder)).toBe(JSON.stringify(reapplied));
    } finally {
      await rm(parent, { recursive: true, force: true });
      await rm(plain.parent, { recursive: true, force: true });
    }
  },
  30_000,
);

test.skipIf(process.platform === "win32")(
  "members that alone change follow the handover both ways, and AGENTS.md lists the alias only while they are there",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, pinned, noChoices);
      expect(await recordedMachine(folder)).toBe(JSON.stringify(pinned));
      const files = (await pending(folder)).files;
      expect(files["AGENTS.md"]).toContain("`ssh example-work.example`");
      // Machines drops them (a Platform below the gate), then writes them
      // again: each time the record follows, and so does AGENTS.md.
      for (const [machine, revision, listed] of [
        [unpinned, 2, false],
        [pinned, 3, true],
      ] as const) {
        expect(await refreshMachineFolder(folder, machine)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision },
        });
        expect(await recordedMachine(folder)).toBe(JSON.stringify(machine));
        const now = (await pending(folder)).files;
        expect(
          (now["AGENTS.md"] ?? "").includes("`ssh example-work.example`"),
        ).toBe(listed);
        if (listed) expect(now).toEqual(files);
      }
      expect(await refreshMachineFolder(folder, pinned)).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const stop of ["prepared", "applied"] as const)
  test.skipIf(process.platform === "win32")(
    `a refresh recording an assigned peer, interrupted after ${stop}, completes by profile-resume with its members exact`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, before, noChoices);
        await expect(
          refreshFolder(folder, pinned, async (step) => {
            if (step === stop) throw new Error("interrupted");
          }),
        ).rejects.toThrow("interrupted");
        expect(await resumeProfileUpdate(folder, 2)).toEqual({
          kind: "recovered",
          revision: 2,
        });
        expect(await recordedMachine(folder)).toBe(JSON.stringify(pinned));
        expect(await refreshMachineFolder(folder, pinned)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

test.skipIf(process.platform === "win32")(
  "a hosted Folder names its foreign top-level entries for update and doctor, a name not shown as itself without its text",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      expect(await readHostedFolderForeignEntries(folder)).toEqual({
        kind: "entries",
        entries: [],
      });
      await mkdir(join(folder, "drafts"));
      await writeFile(join(folder, "evil\u001b[2Jname"), "x");
      await writeFile(join(folder, "notes.txt"), "x");
      expect(await readHostedFolderForeignEntries(folder)).toEqual({
        kind: "entries",
        entries: ["drafts", unshownEntry, "notes.txt"],
      });
      // Nothing of it is read: the owned and tolerated names are not listed.
      expect(await foreignTopLevelEntries(folder)).not.toContain("AGENTS.md");
      expect(await foreignTopLevelEntries(folder)).not.toContain(
        "organizations",
      );
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

// Pablo's review of #817: a top level that cannot be listed is unknown, never
// the answer of a clean Folder. Root reads any directory, so it is skipped.
test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a hosted Folder whose top level cannot be listed is unreadable, not clean",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      // Traverse but no listing: the preferences are read, the names are not.
      await chmod(folder, 0o300);
      expect(await readHostedFolderForeignEntries(folder)).toEqual({
        kind: "unreadable",
      });
    } finally {
      await chmod(folder, 0o700);
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test("a Folder whose state cannot be read is not judged by its top level", async () => {
  const parent = await mkdtemp(join(tmpdir(), "lazurio-foreign-"));
  try {
    await writeFile(join(parent, "stray"), "x");
    for (const folder of [parent, join(parent, "missing")])
      expect(await readHostedFolderForeignEntries(folder)).toEqual({
        kind: "state-unreadable",
      });
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("the update line leaves the decision whose an entry is to the reader, for a mixed list too", () => {
  const line = foreignEntriesText("/home/someone/Lazurio", [
    "drafts",
    "notes.txt",
  ]);
  expect(line).toContain("drafts, notes.txt");
  expect(line).toContain("move there only what is your own");
  expect(line).toContain("leave anyone else's where it is and tell the user");
  expect(line).not.toMatch(/move (it|them) there/);
});

test.skipIf(process.platform === "win32")(
  "a partly applied refresh completes past a foreign top-level entry that appeared meanwhile",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      await expect(
        refreshFolder(folder, after, async (step) => {
          if (step === "prepared") throw new Error("interrupted");
        }),
      ).rejects.toThrow("interrupted");
      // Activation stops after its first replacement (AGENTS.md) …
      await expect(
        applyPreparation(folder, async (step) => {
          if (step === "AGENTS.md") throw new Error("interrupted");
        }),
      ).rejects.toThrow("interrupted");
      // AGENTS.md names no peer since #755; it points to the manual.
      expect(await readFile(join(folder, "AGENTS.md"), "utf8")).toContain(
        "`manual/this-machine.md`, section Relationships",
      );
      const partial = await pending(folder);
      expect(partial.files["manual/this-machine.md"]).not.toContain(
        "example-work",
      );
      // … and a foreign entry that appears now stops no later replacement
      // (decision F10's addendum of 2026-11-03); it stays as it is.
      await mkdir(join(folder, "foreign-root"));
      await writeFile(join(folder, "foreign-root", "notes.txt"), "not ours");
      expect(await resumeProfileUpdate(folder, 2)).toEqual({
        kind: "recovered",
        revision: 2,
      });
      expect(
        await readFile(join(folder, "manual", "this-machine.md"), "utf8"),
      ).toContain(workVmLine.en);
      expect(
        await readFile(join(folder, "foreign-root", "notes.txt"), "utf8"),
      ).toBe("not ours");
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a foreign top-level entry stops neither a profile update nor a refresh, before or after the journal, and stays byte for byte",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, before, noChoices);
      const profile = (await preferences(folder)).profile;
      await writeFile(join(folder, "notes.txt"), "not ours");
      // Before preparation (decision F10's addendum of 2026-11-03): the change
      // goes through and the entry is left exactly as it was.
      expect(
        await updateProfile(folder, 1, {
          profile: { ...profile, locale: "cs" },
        }),
      ).toMatchObject({ kind: "updated" });
      expect((await preferences(folder)).profile.locale).toBe("cs");
      expect(await readFile(join(folder, "notes.txt"), "utf8")).toBe(
        "not ours",
      );
      expect(await refreshMachineFolder(folder, after)).toMatchObject({
        code: 0,
      });
      expect(await readFile(join(folder, "notes.txt"), "utf8")).toBe(
        "not ours",
      );
      // After preparation: the resume of an interrupted profile update too.
      const revision = (await preferences(folder)).revision;
      await expect(
        updateProfile(
          folder,
          revision,
          { profile: { ...profile, locale: "en" } },
          async (step) => {
            if (step === "prepared") throw new Error("interrupted");
          },
        ),
      ).rejects.toThrow("interrupted");
      await writeFile(join(folder, "notes-2.txt"), "not ours either");
      expect(await resumeProfileUpdate(folder, revision + 1)).toEqual({
        kind: "recovered",
        revision: revision + 1,
      });
      expect((await preferences(folder)).profile.locale).toBe("en");
      expect(await readFile(join(folder, "notes.txt"), "utf8")).toBe(
        "not ours",
      );
      expect(await readFile(join(folder, "notes-2.txt"), "utf8")).toBe(
        "not ours either",
      );
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "an assignment that now derives another preset is not carried forward silently",
  async () => {
    const { parent, folder } = await setup();
    try {
      const assigned = (assignment: unknown) =>
        binding({
          ...organization,
          owner: { ...organization.owner, assignment },
        });
      await rm(join(folder, "personalspace"), { recursive: true });
      await initializeMachineFolder(
        folder,
        assigned({ kind: "operator", github_login: "example", github_id: 1 }),
        noChoices,
      );
      const settled = await snapshot(folder);
      const team = assigned({ kind: "team" });
      expect(await refreshMachineFolder(folder, team)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "preset-derivation-changed" },
      });
      expect(await snapshot(folder)).toEqual(settled);
      // The refresh takes only the preset the new assignment derives (#107);
      // another one is refused and nothing is written.
      for (const preset of [
        "hosted-organization-personal",
        "hosted-organization-steward",
      ] as const)
        expect(await refreshMachineFolder(folder, team, preset)).toEqual({
          code: 2,
          result: { kind: "blocked", reason: "preset-not-allowed" },
        });
      expect(await snapshot(folder)).toEqual(settled);
      expect(
        await refreshMachineFolder(folder, team, "hosted-organization-team"),
      ).toEqual({ code: 0, result: { kind: "refreshed", revision: 2 } });
      expect((await preferences(folder)).preset).toEqual({
        name: "hosted-organization-team",
        version: 1,
        selection: "derived",
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

// Decision 0169: a work VM of one operator that the Organization turns into the
// Automated Environment of its persona. The recorded, derived preset is not
// carried forward silently. The profile change runs against the recorded
// binding, whose stated assignment offers only the Work preset (#107), so
// the Steward preset is chosen where the new handover is read: the refresh
// takes it with --preset and records the new binding and preset together.
test.skipIf(process.platform === "win32")(
  "a work VM re-assigned to automation takes the Steward preset through the refresh",
  async () => {
    const { parent, folder } = await setup();
    try {
      await rm(join(folder, "personalspace"), { recursive: true });
      const operator = binding({
        ...organization,
        owner: { ...organization.owner, assignment: assignments.operator },
      });
      await initializeMachineFolder(folder, operator, noChoices);
      const automated = binding({
        ...organization,
        owner: { ...organization.owner, assignment: assignments.automation },
      });
      const settled = await snapshot(folder);
      expect(await refreshMachineFolder(folder, automated)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "preset-derivation-changed" },
      });
      expect(await snapshot(folder)).toEqual(settled);
      const recorded = await preferences(folder);
      expect(
        await updateProfile(folder, recorded.revision, {
          preset: "hosted-organization-steward",
          profile: recorded.profile,
        }),
      ).toEqual({ kind: "blocked", reason: "preset-not-allowed" });
      expect(await snapshot(folder)).toEqual(settled);
      expect(
        await refreshMachineFolder(
          folder,
          automated,
          "hosted-organization-steward",
        ),
      ).toEqual({ code: 0, result: { kind: "refreshed", revision: 2 } });
      const current = await preferences(folder);
      expect(current.preset).toEqual({
        name: "hosted-organization-steward",
        version: 1,
        selection: "derived",
      });
      expect(current.machine.owner.assignment).toEqual(automationAssignment);
      expect(await readFile(join(folder, "AGENTS.md"), "utf8")).toContain(
        "responsible user `example` (GitHub id 12345)",
      );
      // Settled: a plain refresh of the same handover changes nothing.
      expect(await refreshMachineFolder(folder, automated)).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

// Issue #107 changes only new choices: a Folder that recorded the Steward
// preset explicitly on a work VM without assignment keeps it when the
// handover later states an assignment that derives another preset.
test.skipIf(process.platform === "win32")(
  "an explicitly recorded preset stays valid when the handover starts to state an assignment",
  async () => {
    const { parent, folder } = await setup();
    try {
      await rm(join(folder, "personalspace"), { recursive: true });
      await initializeMachineFolder(folder, binding(organization), {
        ...noChoices,
        preset: "hosted-organization-steward",
      });
      // The refresh takes no preset from a handover that derives none; the
      // choice between Organization presets there stays a profile change.
      expect(
        await refreshMachineFolder(
          folder,
          binding(organization),
          "hosted-organization-team",
        ),
      ).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "preset-not-allowed" },
      });
      const operator = binding({
        ...organization,
        owner: { ...organization.owner, assignment: assignments.operator },
      });
      expect(await refreshMachineFolder(folder, operator)).toEqual({
        code: 0,
        result: { kind: "refreshed", revision: 2 },
      });
      const recorded = await preferences(folder);
      expect(recorded.preset).toEqual({
        name: "hosted-organization-steward",
        version: 1,
        selection: "explicit",
      });
      expect(
        await updateProfile(folder, 2, {
          profile: { ...recorded.profile, locale: "cs" },
        }),
      ).toEqual({ kind: "updated", revision: 3 });
      expect((await preferences(folder)).preset.name).toBe(
        "hosted-organization-steward",
      );
      expect(
        await updateProfile(folder, 3, {
          preset: "hosted-organization-team",
          profile: { ...recorded.profile, locale: "cs" },
        }),
      ).toEqual({ kind: "blocked", reason: "preset-not-allowed" });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

// A Folder as an earlier release left it: every generated file carries that
// release's template revision and text this product cannot render, and the
// manifest records exactly those bytes. Nothing else of the Folder changes.
async function renderedBy(folder: string, revision: string) {
  const path = join(folder, ".lazurio", "instructions.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const outputs: Record<string, string> = {};
  for (const output of recordedOutputPaths(manifest.outputs)) {
    const content = `${(
      await readFile(join(folder, output), "utf8")
    ).replaceAll(
      instructionTemplateRevision,
      revision,
    )}\nText of an earlier release.\n`;
    await writeFile(join(folder, output), content);
    outputs[output] = createHash("sha256").update(content).digest("hex");
  }
  await writeFile(
    path,
    JSON.stringify({ ...manifest, templateRevision: revision, outputs }),
  );
}

// The live case of #755: a Folder of an older template revision whose saved
// voice and own instructions no longer fit next to this template. The refresh
// goes through, sets the person's text aside whole and says so; a second
// refresh keeps saying so; a longer text the person enters is refused.
for (const locale of ["cs", "en"] as const)
  test.skipIf(process.platform === "win32")(
    `a refresh over the AGENTS.md limit sets the person's text aside in ${locale} and reports it (#755)`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await rm(join(folder, "personalspace"), { recursive: true });
        const work = binding({
          ...organization,
          owner: { ...organization.owner, assignment: assignments.operator },
          entry: handoverEntry("workspace.example.lazurio.io"),
        });
        await initializeMachineFolder(folder, work, { ...noChoices, locale });
        // Both plain maxima now fit. Long literal fences exercise the same
        // recovery path with saved text that genuinely overflows the page.
        const voice = {
          overrides: { [locale]: "`".repeat(4096) + "~".repeat(4096) },
        };
        const own = "~".repeat(2048) + "`".repeat(2048);
        const path = join(folder, ".lazurio", "preferences.json");
        await writeFile(
          path,
          JSON.stringify({
            ...(await preferences(folder)),
            schemaVersion: 3,
            agentVoice: voice,
            customInstructions: own,
          }),
        );
        await renderedBy(folder, "base-instructions-106");
        expect(await refreshMachineFolder(folder, work)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2, personTextWithheld: true },
        });
        const kept = await preferences(folder);
        expect(kept.agentVoice).toEqual(voice);
        expect(kept.customInstructions).toBe(own);
        const agents = await readFile(join(folder, "AGENTS.md"), "utf8");
        expect(Buffer.byteLength(agents)).toBeLessThanOrEqual(32 * 1024);
        expect(agents).not.toContain(own);
        expect(agents).not.toContain("`".repeat(64));
        expect(agents).not.toContain("~".repeat(64));
        expect(agents).toContain(
          locale === "cs"
            ? "Vlastní tón a pokyny uživatele jsou uložené"
            : "The user's own voice and instructions are saved",
        );
        const manifest = JSON.parse(
          await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
        );
        expect(manifest.templateRevision).toBe(instructionTemplateRevision);
        expect(await refreshFolder(folder, work)).toEqual({
          kind: "unchanged",
          personTextWithheld: true,
        });
        // `lazurio update` on the current Folder reports it too, decided by
        // this version's own renderer without a child.
        expect(
          await refreshFolderWhenBehind({
            base: join(parent, "base"),
            folder,
            product: instructionTemplateRevision,
            env: {},
            run: async () => {
              throw new Error("a current Folder needs no child");
            },
          }),
        ).toEqual({ state: "unchanged", personTextWithheld: true });
        // A prepared transaction the recovery finished, its answer lost: the
        // update still reports the set-aside text.
        await mkdir(join(folder, ".lazurio", "transaction"), {
          recursive: true,
        });
        await writeFile(
          join(folder, ".lazurio", "transaction", "prepared.json"),
          JSON.stringify({ nextRevision: 3 }),
        );
        const resumes: string[][] = [];
        expect(
          await refreshFolderWhenBehind({
            base: join(parent, "base"),
            folder,
            product: instructionTemplateRevision,
            env: {},
            run: async (argv) => {
              resumes.push(argv.slice(1));
              await rm(join(folder, ".lazurio", "transaction"), {
                recursive: true,
              });
              return "timeout";
            },
          }),
        ).toEqual({ state: "refreshed", personTextWithheld: true });
        expect(resumes.map((command) => command[0])).toEqual([
          "profile-resume",
        ]);
        // A new text of the same length is the person's change: refused.
        const longer = await updateOwnInstructions(folder, 2, {
          text: "z".repeat(4096),
        });
        expect(longer.kind).toBe("blocked");
        expect(await preferences(folder)).toEqual(kept);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

for (const locale of ["cs", "en"] as const)
  test.skipIf(process.platform === "win32")(
    `a Folder of an older template revision is re-rendered in ${locale} by the next refresh, and a second refresh is unchanged`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, after, { ...noChoices, locale });
        const initial = await preferences(folder);
        await renderedBy(folder, "base-instructions-3");
        // The same handover: only the template revision differs.
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2 },
        });
        const current = renderOutputs({
          preset: initial.preset.name,
          machine: initial.machine,
          profile: initial.profile,
        });
        for (const [path, text] of recordedOutputEntries(current))
          expect(await readFile(join(folder, path), "utf8")).toBe(text);
        const manifest = JSON.parse(
          await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
        );
        expect(manifest.templateRevision).toBe(instructionTemplateRevision);
        expect(manifest.preferenceRevision).toBe(2);
        for (const [path, text] of recordedOutputEntries(current))
          expect(manifest.outputs[path]).toBe(
            createHash("sha256").update(text).digest("hex"),
          );
        // The recorded choices and the binding are carried forward unchanged.
        expect(await preferences(folder)).toEqual({ ...initial, revision: 2 });
        expect(await readdir(join(folder, ".lazurio", "history"))).toContain(
          "revision-2",
        );
        expect(
          await readFile(join(folder, "personalspace", "keep"), "utf8"),
        ).toBe("synthetic work");
        const settled = await snapshot(folder);
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
        expect(await snapshot(folder)).toEqual(settled);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

test.skipIf(process.platform === "win32")(
  "a profile change upgrades an older template revision through the same planner",
  async () => {
    const { parent, folder } = await setup();
    try {
      await initializeMachineFolder(folder, after, noChoices);
      const initial = await preferences(folder);
      await renderedBy(folder, "base-instructions-3");
      expect(
        await updateProfile(folder, 1, {
          profile: { ...initial.profile, locale: "cs" },
        }),
      ).toEqual({ kind: "updated", revision: 2 });
      expect(await readFile(join(folder, "AGENTS.md"), "utf8")).toContain(
        `<!-- ${instructionTemplateRevision}; `,
      );
      expect(
        await readFile(join(folder, "manual", "this-machine.md"), "utf8"),
      ).toContain(workVmLine.cs);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const path of ["AGENTS.md", "manual/roles.md"] as const)
  test.skipIf(process.platform === "win32")(
    `an upgrade with an edited ${path} is refused by path and nothing is written`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, after, noChoices);
        await renderedBy(folder, "base-instructions-3");
        await appendFile(join(folder, path), "\nmy own note\n");
        const edited = await snapshot(folder);
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 2,
          result: { kind: "blocked", reason: "drift", path },
        });
        expect(await snapshot(folder)).toEqual(edited);
        expect(await readdir(join(folder, ".lazurio"))).not.toContain(
          "transaction",
        );
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

// One revision past the current one, so the next template bump cannot turn
// this downgrade test into an upgrade.
const futureRevision = `base-instructions-${
  Number(instructionTemplateRevision.replace("base-instructions-", "")) + 1
}`;

for (const revision of [futureRevision, "custom-1"])
  test.skipIf(process.platform === "win32")(
    `a Folder rendered by ${revision} is never downgraded or re-rendered`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, after, noChoices);
        await renderedBy(folder, revision);
        const newer = await snapshot(folder);
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 2,
          result: { kind: "blocked", reason: "template-upgrade-required" },
        });
        const profile = (await preferences(folder)).profile;
        expect(
          await updateProfile(folder, 1, {
            profile: { ...profile, locale: "cs" },
          }),
        ).toEqual({ kind: "blocked", reason: "template-upgrade-required" });
        expect(await snapshot(folder)).toEqual(newer);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

// Issue #133: v0.1.8-rc.14 changed the module preparation paragraph of the
// manual (#121) without a new template revision. A Folder rendered by rc.13
// recorded `base-instructions-17` with rc.13's digests; rc.14 rendered other
// bytes under the same revision, so every refresh answered `incomplete-state`
// and the hosting apply failed. The Folder exactly as rc.13 rendered it: this
// product's text with rc.13's revision and rc.13's line of that paragraph,
// the only generated text that differs between the two prereleases.
const rc13 = {
  revision: "base-instructions-17",
  line: {
    cs: "- Toolchain je Bun Operátora v `~/.local/bin/bun`; když chybí, `start` skončí `toolchain-missing` (viz `lazurio tools status`). Aplikaci, jejíž `package.json` nedeklaruje `lazurio.preparation`, `start` nejdřív připraví: `bun install --frozen-lockfile` z `bun.lock` vedle něj (když `node_modules` už odpovídá, nic se nezmění); ten lockfile musí být v checkoutu (jinak `preparation-lockfile-missing`) a selhání instalace je `preparation-install-failed`. Aplikaci s deklarovanou `lazurio.preparation` `start` neinstaluje: `prerequisites-not-ready` znamená, že neprošla její deklarovaná kontrola; nainstaluj závislosti v modulu (`bun install --frozen-lockfile`) a spusť znovu. Každý další důvod `preparation-*` jmenuje soubor, který je potřeba opravit.",
    en: "- The toolchain is the Operator's Bun at `~/.local/bin/bun`; when it is missing, `start` ends with `toolchain-missing` (see `lazurio tools status`). An app whose `package.json` declares no `lazurio.preparation` is prepared by `start` first: `bun install --frozen-lockfile` from the `bun.lock` beside it (nothing changes when `node_modules` already matches); that lockfile must be in the checkout (`preparation-lockfile-missing` otherwise), and a failed install is `preparation-install-failed`. An app that declares `lazurio.preparation` is not installed by `start`: `prerequisites-not-ready` means its declared check failed; install its dependencies in the module (`bun install --frozen-lockfile`) and start again. Every other `preparation-*` reason names the file to fix.",
  },
} as const;
const toolchainLine =
  /^- (Bun, který aplikace připíná|The Bun an app pins) .*$/m;

async function renderedByRc13(folder: string, locale: "cs" | "en") {
  const path = join(folder, ".lazurio", "instructions.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const outputs: Record<string, string> = {};
  let replaced = 0;
  for (const output of recordedOutputPaths(manifest.outputs)) {
    const current = await readFile(join(folder, output), "utf8");
    const content = current
      .replaceAll(instructionTemplateRevision, rc13.revision)
      .replace(toolchainLine, () => {
        replaced++;
        return rc13.line[locale];
      });
    await writeFile(join(folder, output), content);
    outputs[output] = createHash("sha256").update(content).digest("hex");
  }
  // The paragraph is in the building chapter of every work Environment.
  expect(replaced).toBe(1);
  await writeFile(
    path,
    JSON.stringify({ ...manifest, templateRevision: rc13.revision, outputs }),
  );
}

for (const locale of ["cs", "en"] as const)
  test.skipIf(process.platform === "win32")(
    `a work Environment's Folder rendered by v0.1.8-rc.13 in ${locale} is re-rendered by the next refresh, not refused as incomplete-state`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await rm(join(folder, "personalspace"), { recursive: true });
        const work = binding({
          ...organization,
          owner: { ...organization.owner, assignment: assignments.operator },
        });
        await initializeMachineFolder(folder, work, { ...noChoices, locale });
        const initial = await preferences(folder);
        expect(initial.preset.name).toBe("hosted-organization-personal");
        await renderedByRc13(folder, locale);
        expect(await refreshMachineFolder(folder, work)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2 },
        });
        const current = renderOutputs({
          preset: initial.preset.name,
          machine: initial.machine,
          profile: initial.profile,
        });
        for (const [path, text] of recordedOutputEntries(current))
          expect(await readFile(join(folder, path), "utf8")).toBe(text);
        expect(
          await readFile(join(folder, "manual", "working-here.md"), "utf8"),
        ).not.toContain(rc13.line[locale]);
        const manifest = JSON.parse(
          await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
        );
        expect(manifest.templateRevision).toBe(instructionTemplateRevision);
        expect(await refreshMachineFolder(folder, work)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

for (const stop of ["prepared", "applied"] as const)
  test.skipIf(process.platform === "win32")(
    `an upgrade interrupted after ${stop} completes by profile-resume against the recorded digests`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await initializeMachineFolder(folder, after, noChoices);
        const initial = await preferences(folder);
        await renderedBy(folder, "base-instructions-3");
        await expect(
          refreshFolder(folder, after, async (step) => {
            if (step === stop) throw new Error("interrupted");
          }),
        ).rejects.toThrow("interrupted");
        expect(await resumeProfileUpdate(folder, 2)).toEqual({
          kind: "recovered",
          revision: 2,
        });
        const current = renderOutputs({
          preset: initial.preset.name,
          machine: initial.machine,
          profile: initial.profile,
        });
        for (const [path, text] of recordedOutputEntries(current))
          expect(await readFile(join(folder, path), "utf8")).toBe(text);
        expect(await refreshMachineFolder(folder, after)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

// Decision F35 on a Folder an older product rendered. A work Environment with a
// hosted entry, recorded at base-instructions-17 (rc.13 and rc.14) or -18
// (#134), still carries the output rule without the Files link. Its next
// refresh re-renders it, and from then on the agent hands files over with
// `lazurio files link` and points to the Files page. The older line is the
// exact text those revisions rendered for a Linux preset.
const beforeFiles = {
  cs: "- Výstup, který nepatří do repozitáře, ulož do `~/Documents/<úkol>/` a uveď celou cestu; do kořene Folderu nic neukládej.",
  en: "- Save a work product that does not belong in a repository in `~/Documents/<task>/` and give the full path; never write anything at the top level of the Folder.",
} as const;
const filesLine =
  /^- (Výstup, který nepatří do repozitáře|Save a work product that does not belong in a repository).*lazurio files link.*$/m;

async function renderedBefore(
  folder: string,
  locale: "cs" | "en",
  revision: string,
) {
  const path = join(folder, ".lazurio", "instructions.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const outputs: Record<string, string> = {};
  let replaced = 0;
  for (const output of recordedOutputPaths(manifest.outputs)) {
    const current = await readFile(join(folder, output), "utf8");
    const content = current
      .replaceAll(instructionTemplateRevision, revision)
      .replace(filesLine, () => {
        replaced++;
        return beforeFiles[locale];
      });
    await writeFile(join(folder, output), content);
    outputs[output] = createHash("sha256").update(content).digest("hex");
  }
  // The output rule is in AGENTS.md of every hosted work Environment.
  expect(replaced).toBe(1);
  await writeFile(
    path,
    JSON.stringify({ ...manifest, templateRevision: revision, outputs }),
  );
}

for (const revision of ["base-instructions-17", "base-instructions-18"])
  for (const locale of ["cs", "en"] as const)
    test.skipIf(process.platform === "win32")(
      `a work Environment with a hosted entry recorded at ${revision} in ${locale} is re-rendered with the Files handover`,
      async () => {
        const { parent, folder } = await setup();
        try {
          await rm(join(folder, "personalspace"), { recursive: true });
          const work = binding({
            ...organization,
            owner: { ...organization.owner, assignment: assignments.operator },
            entry: handoverEntry("workspace.example.lazurio.io"),
          });
          await initializeMachineFolder(folder, work, { ...noChoices, locale });
          await renderedBefore(folder, locale, revision);
          expect(
            await readFile(join(folder, "AGENTS.md"), "utf8"),
          ).not.toContain("lazurio files link");
          expect(await refreshMachineFolder(folder, work)).toEqual({
            code: 0,
            result: { kind: "refreshed", revision: 2 },
          });
          const agents = await readFile(join(folder, "AGENTS.md"), "utf8");
          expect(agents).toContain("`lazurio files link <");
          expect(agents).toContain(
            "https://launchpad.workspace.example.lazurio.io/files",
          );
          expect(agents).not.toContain(beforeFiles[locale]);
          const manifest = JSON.parse(
            await readFile(
              join(folder, ".lazurio", "instructions.json"),
              "utf8",
            ),
          );
          expect(manifest.templateRevision).toBe(instructionTemplateRevision);
          expect(await refreshMachineFolder(folder, work)).toEqual({
            code: 0,
            result: { kind: "unchanged" },
          });
        } finally {
          await rm(parent, { recursive: true, force: true });
        }
      },
    );

// The home access service's origin (decision F70) renders nothing in the
// Folder; only the machine commands act on it. A handover that changes only
// it is still recorded, both ways, never left behind.
test.skipIf(process.platform === "win32")(
  "a refresh records the access service's origin alone, both ways, and renders the same files",
  async () => {
    const { parent, folder } = await setup();
    try {
      const plain = binding(personal);
      const declared = binding({
        ...personal,
        access_service: {
          origin:
            "http://example-conglomerate-host.tailnet.example.invalid:8444",
        },
      });
      await initializeMachineFolder(folder, plain, noChoices);
      const files = (await pending(folder)).files;
      for (const [machine, revision] of [
        [declared, 2],
        [plain, 3],
      ] as const) {
        expect(await refreshMachineFolder(folder, machine)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision },
        });
        expect(await recordedMachine(folder)).toBe(JSON.stringify(machine));
        expect((await pending(folder)).files).toEqual(files);
      }
      expect(await refreshMachineFolder(folder, plain)).toEqual({
        code: 0,
        result: { kind: "unchanged" },
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);
