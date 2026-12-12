import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentScope, scopeAdmits } from "../src/content/model";
import { FolderAdoptionError } from "../src/folder/handover-layout";
import {
  type MachineBinding,
  ownerOrganizationCorrection,
  sameMachine,
} from "../src/folder/machine-binding";
import { recordedOutputPaths } from "../src/folder/outputs";
import {
  refreshFolder,
  resumeProfileUpdate,
} from "../src/folder/update-profile";
import { ownerOrganizationKey } from "../src/machine/binding";
import {
  initializeMachineFolder,
  refreshMachineFolder,
} from "../src/machine/cli";
import { parseMachineContext } from "../src/machine/context";
import { assignments, binding } from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";

// Decision F10's addendum of 2026-11-27 (#1281): a work Environment whose
// handover names its Owner Organization by a new login (`exampleorg`) is the
// same Machine only when its Folder recorded the same Organization id the
// handover names; everything else in the identity is the same. The earlier
// correction by `organization_key` alone (addendum of 2026-11-11) is
// retired: from the handover alone a relabelled Folder cannot be told from a
// renamed Organization.
const key = "ExampleOrg";
const { team: _, ...owner } = organization.owner;
const workHandover = (
  overrides: Readonly<{
    organization?: string;
    organizationKey?: string | null;
    name?: string;
    team?: string;
    hostname?: string;
  }> = {},
) => {
  const { organization_key: _key, ...rest } = owner;
  return {
    ...organization,
    machine: {
      ...organization.machine,
      name: overrides.name ?? organization.machine.name,
    },
    owner: {
      ...rest,
      organization: overrides.organization ?? "example",
      ...(overrides.organizationKey === null
        ? {}
        : { organization_key: overrides.organizationKey ?? key }),
      ...(overrides.team === undefined ? {} : { team: overrides.team }),
      assignment: assignments.operator,
    },
    network: {
      ...organization.network,
      headscale_hostname:
        overrides.hostname ?? organization.network.headscale_hostname,
    },
  };
};
const organizationId = 7001;
// The vendored schema of this release reads no `owner.organization_id` yet
// (Machines#1627), so the bindings carry it as the Folder records it.
const withId = (bound: MachineBinding, id = organizationId): MachineBinding => {
  if (bound.owner.kind !== "organization") throw new Error("fixture");
  return { ...bound, owner: { ...bound.owner, organizationId: id } };
};
const recorded = withId(binding(workHandover()));
const relabelled = withId(
  binding(workHandover({ organization: "exampleorg" })),
);
const noChoices = {
  preset: undefined,
  locale: undefined,
  detail: undefined,
  coordination: undefined,
} as const;
const installRequest = { kind: "organization", login: key } as const;

async function setup(initial: MachineBinding = recorded) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "binding-correction-")),
  );
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o700 });
  if (initial.kind === "personal-vm")
    await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  expect(await initializeMachineFolder(folder, initial, noChoices)).toEqual({
    code: 0,
    result: expect.objectContaining({ kind: "initialized", revision: 1 }),
  });
  return { parent, folder };
}

// Every generated file, both state files and the history, byte for byte.
async function snapshot(folder: string) {
  const files: Record<string, string> = {};
  const manifest = JSON.parse(
    await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
  );
  for (const path of recordedOutputPaths(manifest.outputs))
    files[path] = await readFile(join(folder, path), "utf8");
  for (const name of ["preferences.json", "instructions.json"])
    files[name] = await readFile(join(folder, ".lazurio", name), "utf8");
  return {
    files,
    history: (await readdir(join(folder, ".lazurio", "history"))).sort(),
    state: (await readdir(join(folder, ".lazurio"))).sort(),
  };
}

async function preferences(folder: string) {
  return JSON.parse(
    await readFile(join(folder, ".lazurio", "preferences.json"), "utf8"),
  );
}

const admitted = async (folder: string) => {
  const state = await preferences(folder);
  return scopeAdmits(
    contentScope(state.preset.name, state.machine),
    installRequest,
  );
};

test("the handover's organization_key is read only from a work Environment's Organization owner", () => {
  const parse = (document: unknown) =>
    parseMachineContext(Buffer.from(JSON.stringify(document)));
  expect(ownerOrganizationKey(parse(workHandover()))).toBe(key);
  expect(
    ownerOrganizationKey(parse(workHandover({ organizationKey: null }))),
  ).toBeUndefined();
  expect(ownerOrganizationKey(parse(personal))).toBeUndefined();
});

test("only the Owner Organization, renamed under the same recorded id, is a correction", () => {
  expect(ownerOrganizationCorrection(recorded, relabelled, key)).toBe(
    "owner-renamed",
  );
  // The key is not read: the id alone decides.
  expect(ownerOrganizationCorrection(recorded, relabelled, undefined)).toBe(
    "owner-renamed",
  );
  // Nothing to correct.
  expect(ownerOrganizationCorrection(recorded, recorded, key)).toBeNull();
  expect(ownerOrganizationCorrection(relabelled, relabelled, key)).toBeNull();
  expect(ownerOrganizationCorrection(null, relabelled, key)).toBeNull();
  expect(ownerOrganizationCorrection(recorded, null, key)).toBeNull();
  // No recorded id (a Folder relabelled before the id existed among them),
  // no live id or another id: another Owner, whatever the key says.
  const unidentified = binding(workHandover());
  expect(ownerOrganizationCorrection(unidentified, relabelled, key)).toBeNull();
  expect(
    ownerOrganizationCorrection(
      unidentified,
      binding(workHandover({ organization: "exampleorg" })),
      key,
    ),
  ).toBeNull();
  expect(
    ownerOrganizationCorrection(
      recorded,
      binding(workHandover({ organization: "exampleorg" })),
      key,
    ),
  ).toBeNull();
  expect(
    ownerOrganizationCorrection(recorded, withId(relabelled, 9009), key),
  ).toBeNull();
  // Any other part of the identity differs as well.
  for (const other of [
    { name: "another" },
    { team: "sample-team" },
    { hostname: "another-workspace" },
  ])
    expect(
      ownerOrganizationCorrection(
        recorded,
        withId(binding(workHandover({ organization: "exampleorg", ...other }))),
        key,
      ),
    ).toBeNull();
  // The Owner's kind differs: a person's Environment is never corrected
  // into an Organization's, nor the other way round.
  const person = binding(personal);
  expect(ownerOrganizationCorrection(person, relabelled, key)).toBeNull();
  expect(ownerOrganizationCorrection(relabelled, person, key)).toBeNull();
  // A personal (principal) owner is never corrected, whatever the key.
  const renamed = binding({
    ...personal,
    owner: { ...personal.owner, github_login: "exampleorg" },
  });
  expect(ownerOrganizationCorrection(person, renamed, key)).toBeNull();
});

test.skipIf(process.platform === "win32")(
  "the refresh records the corrected Owner Organization in one archived transaction; install and the identity follow it",
  async () => {
    const { parent, folder } = await setup();
    try {
      // The label is not the Organization's login: an install is refused.
      expect(await admitted(folder)).toBe(false);
      const before = await snapshot(folder);
      const { preset } = await preferences(folder);
      // Without the Organization id in the handover the identity is another
      // Machine's, whatever its key.
      await expect(
        initializeMachineFolder(
          folder,
          binding(workHandover({ organization: "exampleorg" })),
          noChoices,
          false,
          key,
        ),
      ).rejects.toEqual(new FolderAdoptionError("binding-changed", ".lazurio"));
      // folder-init on that Folder says what the refresh will do, and writes
      // nothing.
      expect(
        await initializeMachineFolder(
          folder,
          relabelled,
          noChoices,
          false,
          key,
        ),
      ).toEqual({
        code: 0,
        result: {
          kind: "already-adopted",
          revision: 1,
          preset,
          bindingCorrection: "owner-renamed",
          next: expect.stringContaining("folder-refresh"),
        },
      });
      expect(await snapshot(folder)).toEqual(before);

      expect(
        await refreshMachineFolder(folder, relabelled, undefined, key),
      ).toEqual({
        code: 0,
        result: {
          kind: "refreshed",
          revision: 2,
          bindingCorrected: "owner-renamed",
        },
      });
      const state = await preferences(folder);
      expect(state.revision).toBe(2);
      expect(state.machine).toEqual(JSON.parse(JSON.stringify(relabelled)));
      expect(state.preset).toEqual(preset);
      expect((await snapshot(folder)).history).toEqual([
        ...before.history,
        "revision-2",
      ]);
      expect(await admitted(folder)).toBe(true);

      // The same handover again: the identity is the recorded one now.
      expect(
        await refreshMachineFolder(folder, relabelled, undefined, key),
      ).toEqual({ code: 0, result: { kind: "unchanged" } });
      expect(
        await initializeMachineFolder(folder, relabelled, noChoices),
      ).toMatchObject({ code: 0, result: { kind: "already-adopted" } });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

const refused: readonly Readonly<{
  label: string;
  live: MachineBinding;
  key: string | undefined;
  initial?: MachineBinding;
}>[] = [
  {
    label: "the handover names no Organization id",
    live: binding(workHandover({ organization: "exampleorg" })),
    key,
  },
  {
    label: "the handover names another Organization id",
    live: withId(relabelled, 9009),
    key,
  },
  {
    label:
      "the Folder recorded no Organization id (relabelled by its key alone)",
    live: relabelled,
    key,
    initial: binding(workHandover()),
  },
  {
    label: "the Machine's name differs as well",
    live: withId(
      binding(workHandover({ organization: "exampleorg", name: "other" })),
    ),
    key,
  },
  {
    label: "the Team differs as well",
    live: withId(
      binding(
        workHandover({ organization: "exampleorg", team: "sample-team" }),
      ),
    ),
    key,
  },
  {
    label: "the tailnet node differs as well",
    live: withId(
      binding(
        workHandover({ organization: "exampleorg", hostname: "other-node" }),
      ),
    ),
    key,
  },
  {
    label: "the Owner's kind differs",
    live: relabelled,
    key,
    initial: binding(personal),
  },
  {
    label: "a personal Environment's principal owner changed",
    live: binding({
      ...personal,
      owner: { ...personal.owner, github_login: "exampleorg" },
    }),
    key,
    initial: binding(personal),
  },
];

for (const { label, live, key: given, initial } of refused)
  test.skipIf(process.platform === "win32")(
    `refused as another Machine, nothing written: ${label}`,
    async () => {
      const { parent, folder } = await setup(initial);
      try {
        const settled = await snapshot(folder);
        // The adoption check refuses it by name …
        await expect(
          refreshMachineFolder(folder, live, undefined, given),
        ).rejects.toEqual(
          new FolderAdoptionError("binding-changed", ".lazurio"),
        );
        // … and so does the planner under the transaction lock.
        expect(
          await refreshFolder(folder, live, undefined, undefined, given),
        ).toEqual({ kind: "blocked", reason: "binding-changed" });
        expect(await snapshot(folder)).toEqual(settled);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

for (const stop of ["prepared", "applied"] as const)
  test.skipIf(process.platform === "win32")(
    `a correcting refresh interrupted after ${stop} is completed by profile-resume`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await expect(
          refreshFolder(
            folder,
            relabelled,
            async (step) => {
              if (step === stop) throw new Error("interrupted");
            },
            undefined,
            key,
          ),
        ).rejects.toThrow("interrupted");
        expect(await resumeProfileUpdate(folder, 2)).toEqual({
          kind: "recovered",
          revision: 2,
        });
        expect((await preferences(folder)).machine).toEqual(
          JSON.parse(JSON.stringify(relabelled)),
        );
        expect(await admitted(folder)).toBe(true);
        expect(
          await refreshMachineFolder(folder, relabelled, undefined, key),
        ).toEqual({ code: 0, result: { kind: "unchanged" } });
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

test.skipIf(process.platform === "win32")(
  "once the Folder recorded the Organization id, a missing or another id under the same login is another Machine; the first id is recorded",
  async () => {
    // A handover that newly names the id is a new document (new digest).
    const rewritten = (bound: MachineBinding): MachineBinding => ({
      ...bound,
      contextDigest: "f".repeat(64),
    });
    const { parent, folder } = await setup(binding(workHandover()));
    try {
      // The first id under the unchanged login: an ordinary refresh.
      expect(
        await refreshMachineFolder(
          folder,
          rewritten(withId(binding(workHandover()))),
          undefined,
          key,
        ),
      ).toMatchObject({ code: 0, result: { kind: "refreshed" } });
      expect((await preferences(folder)).machine.owner.organizationId).toBe(
        organizationId,
      );
      const settled = await snapshot(folder);
      // Then another id, or none, under the same login: refused everywhere.
      for (const live of [
        withId(binding(workHandover()), 9009),
        binding(workHandover()),
      ]) {
        await expect(
          refreshMachineFolder(folder, live, undefined, key),
        ).rejects.toEqual(
          new FolderAdoptionError("binding-changed", ".lazurio"),
        );
        expect(
          await refreshFolder(folder, live, undefined, undefined, key),
        ).toEqual({ kind: "blocked", reason: "binding-changed" });
        await expect(
          initializeMachineFolder(folder, live, noChoices, false, key),
        ).rejects.toEqual(
          new FolderAdoptionError("binding-changed", ".lazurio"),
        );
      }
      expect(await snapshot(folder)).toEqual(settled);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test("sameMachine: a recorded id must be named again; a first one is the same Machine", () => {
  const plain = binding(workHandover());
  expect(sameMachine(plain, withId(plain))).toBe(true);
  expect(sameMachine(withId(plain), withId(plain))).toBe(true);
  expect(sameMachine(withId(plain), plain)).toBe(false);
  expect(sameMachine(withId(plain), withId(plain, 9009))).toBe(false);
});
