import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseMachineBinding } from "../src/folder/machine-binding";
import { derivePreset } from "../src/folder/presets";
import { machineBinding } from "../src/machine/binding";
import {
  initializeMachineFolder,
  machineFailureAnswer,
  refreshMachineFolder,
} from "../src/machine/cli";
import {
  machineContextPath,
  parseMachineContext,
  readMachineContext,
} from "../src/machine/context";
import { assignments } from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";

// Synthetic inputs. Placement changes neither the Owner nor assignment/preset.
const { vmid: _vmid, ...standaloneMachine } = organization.machine;
const standalone = {
  ...organization,
  machine: standaloneMachine,
  owner: { ...organization.owner, assignment: assignments.operator },
  host: {
    kind: "provider-estate",
    estate_id: "example-estate",
    custody_repository: "Example/infra",
    record_path: "machines/workspace.json",
  },
};
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const binding = (value: unknown) => {
  const document = bytes(value);
  return machineBinding(
    parseMachineContext(document),
    createHash("sha256").update(document).digest("hex"),
  );
};
const noChoices = {
  preset: undefined,
  locale: undefined,
  detail: undefined,
} as const;

for (const [placement, base] of [
  ["Proxmox", organization],
  ["standalone", standalone],
] as const) {
  for (const [assignment, preset] of [
    [assignments.operator, "hosted-organization-personal"],
    [assignments.team, "hosted-organization-team"],
  ] as const) {
    const document = { ...base, owner: { ...base.owner, assignment } };
    test(`${placement} ${assignment.kind} handover preserves input, binds and derives the same preset`, () => {
      const context = parseMachineContext(bytes(document));
      expect(JSON.stringify(context)).toBe(JSON.stringify(document));
      expect(Object.isFrozen(context.host)).toBe(true);
      const projected = binding(document);
      expect(projected.host).toEqual(
        placement === "Proxmox"
          ? { kind: "virtualization-host", id: "example-host" }
          : { kind: "provider-estate", id: "example-estate" },
      );
      expect(
        parseMachineBinding(JSON.parse(JSON.stringify(projected))),
      ).toEqual(projected);
      expect(derivePreset(projected)).toBe(preset);
      expect(projected.owner).toEqual(
        binding({ ...organization, owner: document.owner }).owner,
      );
    });

    for (const locale of ["cs", "en"] as const)
      test(`${placement} ${assignment.kind} ${locale}: initialize and refresh the Folder with the declared placement`, async () => {
        const parent = await realpath(
          await mkdtemp(join(tmpdir(), "standalone-handover-")),
        );
        const folder = join(parent, "Lazurio");
        try {
          await mkdir(join(folder, "organizations"), {
            recursive: true,
            mode: 0o700,
          });
          await chmod(folder, 0o700);
          const projected = binding(document);
          expect(
            await initializeMachineFolder(folder, projected, {
              ...noChoices,
              locale,
            }),
          ).toMatchObject({
            code: 0,
            result: { kind: "initialized", preset: { name: preset } },
          });
          const agents = await readFile(join(folder, "AGENTS.md"), "utf8");
          const manual = await readFile(
            join(folder, "manual/this-machine.md"),
            "utf8",
          );
          for (const text of [agents, manual]) {
            expect(text).toContain(projected.host.kind);
            expect(text).toContain(projected.host.id);
          }
          expect(
            await initializeMachineFolder(folder, projected, noChoices),
          ).toMatchObject({ code: 0, result: { kind: "already-adopted" } });
          expect(await refreshMachineFolder(folder, projected)).toMatchObject({
            code: 0,
            result: { kind: "unchanged" },
          });
          const changed = binding({
            ...document,
            installed: {
              ...document.installed,
              deployment_head: "c".repeat(40),
            },
          });
          expect(await refreshMachineFolder(folder, changed)).toMatchObject({
            code: 0,
            result: { kind: "refreshed", bindingRebound: "handover-digest" },
          });
          expect(await readFile(join(folder, "AGENTS.md"), "utf8")).toBe(
            agents,
          );
        } finally {
          await rm(parent, { recursive: true, force: true });
        }
      });
  }
}

test("the existing personal handover still requires its original VM id and projects unchanged", () => {
  expect(JSON.stringify(parseMachineContext(bytes(personal)))).toBe(
    JSON.stringify(personal),
  );
  expect(binding(personal).host).toEqual({
    kind: "provider-estate",
    id: personal.host.estate_id,
  });
  const { vmid: _, ...machine } = personal.machine;
  expect(() => parseMachineContext(bytes({ ...personal, machine }))).toThrow(
    "machine-context-invalid",
  );
});

const invalid = {
  "standalone with null vmid": {
    ...standalone,
    machine: { ...standalone.machine, vmid: null },
  },
  "standalone with invented vmid": {
    ...standalone,
    machine: { ...standalone.machine, vmid: 900 },
  },
  "Proxmox without vmid": { ...organization, machine: standalone.machine },
  "Proxmox with null vmid": {
    ...organization,
    machine: { ...organization.machine, vmid: null },
  },
  "standalone without host": { ...standalone, host: undefined },
  "standalone without estate": {
    ...standalone,
    host: { ...standalone.host, estate_id: undefined },
  },
  "standalone without custody": {
    ...standalone,
    host: { ...standalone.host, custody_repository: undefined },
  },
  "standalone without record path": {
    ...standalone,
    host: { ...standalone.host, record_path: undefined },
  },
  "standalone with null record path": {
    ...standalone,
    host: { ...standalone.host, record_path: null },
  },
  "standalone with traversal": {
    ...standalone,
    host: { ...standalone.host, record_path: "../private.json" },
  },
  "standalone with Proxmox machine id": {
    ...standalone,
    host: { ...standalone.host, machine_id: "example-host" },
  },
  "standalone with Proxmox provider": {
    ...standalone,
    host: { ...standalone.host, provider: "example" },
  },
  "standalone with Principal owner": { ...standalone, owner: personal.owner },
  "standalone with personal kind": {
    ...standalone,
    machine: { ...standalone.machine, kind: "personal-vm" },
  },
  "standalone without assignment": { ...standalone, owner: organization.owner },
  "standalone with automation": {
    ...standalone,
    owner: { ...standalone.owner, assignment: assignments.automation },
  },
  "standalone with auth assignment": {
    ...standalone,
    owner: {
      ...standalone.owner,
      assignment: { kind: "operator", source: "auth" },
    },
    assignment_receipt: {
      path: "/etc/lazurio/assignment.json",
      schema_version: "lazurio.assignment.v1",
    },
  },
  "standalone with services assignment": {
    ...standalone,
    owner: { ...standalone.owner, assignment: { kind: "services" } },
  },
  "standalone with empty services": { ...standalone, services: [] },
  "standalone with services": {
    ...standalone,
    services: [{ id: "health", kind: "diagnostics" }],
  },
};
for (const [name, document] of Object.entries(invalid))
  test(`${name} is refused with a bounded actionable answer`, () => {
    try {
      parseMachineContext(bytes(document));
      throw new Error("Expected invalid input");
    } catch (error) {
      expect(machineFailureAnswer(error)).toMatchObject({
        code: 2,
        result: {
          kind: "blocked",
          reason: "machine-context-invalid",
          next: expect.stringContaining("verify the handover"),
        },
      });
    }
  });

test("a stored standalone binding requires the same explicit assignment as its handover", () => {
  const projected = binding(standalone);
  for (const assignment of [
    undefined,
    { kind: "services" },
    { kind: "automation", githubLogin: "example", githubId: 12345 },
    {
      kind: "operator",
      account: {
        username: "example",
        subject: "https://auth.example.invalid/realms/workspace/0000-0001",
        github: null,
      },
    },
  ]) {
    const owner = JSON.parse(
      JSON.stringify({ ...projected.owner, assignment }),
    );
    expect(() => parseMachineBinding({ ...projected, owner })).toThrow(
      "Standalone Organization Machine binding requires an operator or team assignment",
    );
  }
  expect(() =>
    parseMachineBinding({
      ...projected,
      owner: { kind: "principal", githubLogin: "example", githubId: 12345 },
    }),
  ).toThrow("Machine binding mixes handover branches");
});

test("the custodied file reader accepts standalone placement and refuses an incomplete handover before binding", async () => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "standalone-context-")),
  );
  const file = join(root, machineContextPath);
  const source = {
    platform: "linux",
    root,
    custodian: process.getuid?.() ?? -1,
  };
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, bytes(standalone), { mode: 0o600 });
    const observed = await readMachineContext(source);
    expect(JSON.stringify(observed.context)).toBe(JSON.stringify(standalone));
    expect(
      parseMachineBinding(
        JSON.parse(
          JSON.stringify(machineBinding(observed.context, observed.digest)),
        ),
      )?.host,
    ).toEqual({ kind: "provider-estate", id: "example-estate" });
    const incomplete = bytes(invalid["standalone without record path"]);
    await writeFile(file, incomplete);
    await expect(readMachineContext(source)).rejects.toMatchObject({
      code: "machine-context-invalid",
    });
    expect(await readFile(file)).toEqual(incomplete);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
