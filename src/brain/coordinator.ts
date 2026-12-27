import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type MachineBinding,
  type MachineOwner,
  unknownAssignment,
} from "../folder/machine-binding";
import { isSensitiveMachine, visitorPreset } from "../folder/presets";
import { declaredVault, type VaultDeclaration } from "./vault";

// The brain of an Environment's coordinator (decision F44's addendum of
// 2026-12-27; root decisions 0046 and 0169): the standing thread that keeps
// an overview of an Organization's Environment, in a folder of its own, as
// Buddy is in his. Its folder alone switches the brain on, by naming the
// Organization's private repository that keeps the vault. Where it does not,
// `lazurio brain` answers as before, and a person's vault never comes here.

/** The coordinator's folder in the operator's home. */
export const coordinatorFolder = (home: string) => join(home, "Koordinator");

/** The Organization whose Environment may have a coordinator with a brain:
 * one that a single account works in (`operator`, `automation`). A Team or
 * services Environment names nobody, a Sensitive one keeps out what it can
 * and a public one has no memory. */
function organizationOf(
  machine: MachineBinding | null,
): Extract<MachineOwner, { kind: "organization" }> | null {
  if (
    machine?.owner.kind !== "organization" ||
    isSensitiveMachine(machine) ||
    visitorPreset(machine) !== null
  )
    return null;
  const { assignment } = machine.owner;
  if (assignment === undefined) return null;
  switch (assignment.kind) {
    case "operator":
    case "automation":
      return machine.owner;
    case "team":
    case "services":
      return null;
    default:
      return unknownAssignment(assignment);
  }
}

/** The vault the coordinator's folder declares in `coordinator.json`, under
 * the member a Personalspace declares its own by: a repository of the
 * Environment's Organization, never the root its handover names. `none`
 * where the coordinator has no brain, or the Environment no coordinator. */
export async function coordinatorVault(
  home: string,
  machine: MachineBinding | null,
): Promise<VaultDeclaration> {
  const owner = organizationOf(machine);
  if (owner === null) return { state: "none" };
  const directory = coordinatorFolder(home);
  let document: unknown;
  try {
    document = JSON.parse(
      await readFile(join(directory, "coordinator.json"), "utf8"),
    );
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { state: "none" }
      : { state: "unreadable", directory };
  }
  return declaredVault(
    directory,
    document,
    owner.organization,
    owner.rootRepository?.locator,
  );
}
