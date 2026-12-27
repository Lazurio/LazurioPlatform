import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brainStatusText } from "../src/brain/cli";
import { coordinatorVault } from "../src/brain/coordinator";
import { processBrainHost } from "../src/brain/host";
import type { MachineBinding } from "../src/folder/machine-binding";
import { initializeMachineFolder } from "../src/machine/cli";
import { bindings, organizationWithEntry } from "./fixtures/machine-bindings";

// The brain of an Environment's coordinator (F44's addendum of 2026-12-27):
// only where the coordinator's folder switches it on, in an Organization's
// Environment that one account works in. Everywhere else `lazurio brain`
// answers as before. Fictional Organization and repositories; no network.

const repo = "Example/example-coordinator-gbrain";
const declaring = (github_repo: unknown) =>
  JSON.stringify({ gbrain: { repository: { github_repo } } });

let root: string;
let home: string;
let folder: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "brain-coordinator-")));
  home = join(root, "home");
  folder = join(home, "Koordinator");
  await mkdir(folder, { recursive: true, mode: 0o700 });
});
afterEach(() => rm(root, { recursive: true, force: true }));
const write = (text: string) =>
  writeFile(join(folder, "coordinator.json"), text);

describe("the vault a coordinator's folder declares", () => {
  test("in the Environment of one account, the Organization's repository, whatever the login's case", async () => {
    await write(declaring(repo));
    for (const machine of [bindings.assignedOperator, bindings.automated])
      expect(await coordinatorVault(home, machine)).toEqual({
        state: "declared",
        directory: folder,
        repo,
      });
  });

  test("any other Environment has no coordinator with a brain, though the file is there", async () => {
    await write(declaring(repo));
    const others: Readonly<Record<string, MachineBinding | null>> = {
      workstation: null,
      personal: bindings.personal,
      "no assignment": bindings.organization,
      "a Team without assignment": bindings.team,
      team: bindings.assignedTeam,
      services: bindings.assignedServices,
      sensitive: bindings.sensitive,
      public: organizationWithEntry(
        20000,
        "workspace.example.lazurio.io",
        false,
        false,
        true,
        "operator",
      ),
    };
    for (const [kind, machine] of Object.entries(others))
      expect([kind, await coordinatorVault(home, machine)]).toEqual([
        kind,
        { state: "none" },
      ]);
  });

  test("no file, and a file that names no vault, switch nothing on", async () => {
    const machine = bindings.assignedOperator;
    expect((await coordinatorVault(home, machine)).state).toBe("none");
    await write("{}");
    expect((await coordinatorVault(home, machine)).state).toBe("none");
  });

  test("a file that is not JSON, another shape, someone else's repository and the Organization's root are refused", async () => {
    const machine: MachineBinding = {
      ...bindings.assignedOperator,
      owner: {
        kind: "organization",
        organization: "example",
        team: null,
        assignment: { kind: "operator", githubLogin: "example", githubId: 1 },
        rootRepository: { locator: "Example/Example_GEN3", repositoryId: 2 },
      },
    };
    const state = async (text: string) => {
      await write(text);
      return (await coordinatorVault(home, machine)).state;
    };
    expect(await state(declaring(repo))).toBe("declared");
    expect(await state("not JSON")).toBe("unreadable");
    expect(await state(declaring("no-owner"))).toBe("unknown-shape");
    expect(await state(declaring("bob-example/bob-example-gbrain"))).toBe(
      "foreign-owner",
    );
    expect(await state(declaring("example/example_gen3"))).toBe(
      "foreign-owner",
    );
  });
});

describe.skipIf(process.platform !== "linux")("lazurio brain there", () => {
  const hostOf = async (machine: MachineBinding) => {
    const lazurio = join(home, "Lazurio");
    for (const part of ["", "organizations", "personalspace"])
      await mkdir(join(lazurio, part), { mode: 0o700 });
    await initializeMachineFolder(lazurio, machine, {
      preset: undefined,
      locale: undefined,
      detail: undefined,
      coordination: undefined,
    });
    return processBrainHost({
      hostedFolder: async () => lazurio,
      env: { HOME: home, PATH: process.env.PATH },
      platform: "linux",
      run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      service: async () => ({ exitCode: 0, stdout: "" }),
    });
  };

  test("a Work Environment is not-personal until the coordinator's folder switches the brain on, and again once it does not", async () => {
    const host = await hostOf(bindings.assignedOperator);
    const off = { kind: "unsupported", reason: "not-personal" } as const;
    expect(await host.context()).toEqual(off);
    expect(host.vault?.declaration).toBeUndefined();

    await write(declaring(repo));
    expect(await host.context()).toEqual({ kind: "supported" });
    expect(host.vault?.declaration).toEqual({
      state: "declared",
      directory: folder,
      repo,
    });
    // No Buddy is there whose turn a restart would wait for.
    expect(await host.idle?.()).toBe(true);

    await write(declaring("bob-example/bob-example-gbrain"));
    expect(await host.context()).toEqual({
      kind: "unsupported",
      reason: "coordinator-vault",
    });
    expect(host.vault?.declaration).toBeUndefined();

    await rm(join(folder, "coordinator.json"));
    expect(await host.context()).toEqual(off);
  });

  test("a Personal Environment keeps the person's own vault, whatever that file says", async () => {
    await write(declaring(repo));
    const host = await hostOf(bindings.personal);
    expect(await host.context()).toEqual({ kind: "supported" });
    expect(host.vault?.declaration).toBeUndefined();
  });

  test("a Team Environment stays without a brain", async () => {
    await write(declaring(repo));
    const host = await hostOf(bindings.assignedTeam);
    expect(await host.context()).toEqual({
      kind: "unsupported",
      reason: "not-personal",
    });
  });
});

test("the refusal says which file and member to correct, and no value from it", () => {
  const text = brainStatusText({
    state: "unsupported",
    reason: "coordinator-vault",
  });
  expect(text).toContain("~/Koordinator/coordinator.json");
  expect(text).toContain("gbrain.repository.github_repo");
});
