import { isAbsolute, join } from "node:path";
import { enableToolForAgents } from "../folder/enable-tool";
import { withFolderReadLock } from "../folder/lock";
import { inspectOwnedDirectory } from "../folder/owned-directory";
import { visitorPreset } from "../folder/presets";
import { readFolderState } from "../folder/read-state";
import { presetKinds } from "../launchpad/shell-document";
import {
  bindMachineOperator,
  type MachineContext,
  MachineContextError,
  productionMachineContextSource,
  readMachineContext,
} from "../machine/context";
import {
  type HostedOperatorSources,
  readLinuxOperator,
} from "../machine/operator";
import { vaultToolName } from "../tools/catalog";
import type { ToolRunner } from "../tools/status";
import { resolveInstallBase } from "../update/base";
import { connectBw } from "./connected";
import { type ConnectionRecord, readConnectionRecord } from "./connection";
import {
  connectionDirectory,
  personalOwnerName,
  personalVaultContextOf,
  personalVaultName,
  type VaultContext,
  type VaultEnvironmentKind,
  type VaultNeedsConnection,
  type VaultUnsupported,
  type VaultUnsupportedReason,
  vaultContextOf,
  vaultStateDirectory,
} from "./context";
import type { HostPilotContext, VaultHost, VaultJournalEntry } from "./flow";
import { type PilotContext, pilotContextOf } from "./legacy-0197/context";
import { pilotConnected } from "./legacy-0197/pilot";

// The production composition of the Environment vault (decisions F43, F53):
// the facts of this Remote Environment from its root-issued handover, read
// anew for every operation, and the kind of the Environment from its Folder.
// Only the handover's declared operator, in a hosted Folder on Linux, has a
// vault; everything else is a workstation of the second wave or a handover
// that cannot be trusted, and refuses before anything runs. A handover that
// names no vault yet may still be a 0197 pilot's (legacy-0197/). A personal
// Environment whose handover names no vault and that is no connected pilot
// keeps its vault in its person's own Bitwarden (root decision 0203 point
// 7): connected as its connection records it, or waiting for its person. A
// personal Environment's connected pilot is offered that connection too, on
// its person's confirmation, which ends the pilot for good (F53's proposed
// addendum of 2026-12-03).

const unsupported = (reason: VaultUnsupportedReason): VaultUnsupported =>
  Object.freeze({ kind: "unsupported", reason });

/** The vault facts of the Environment one Folder records. */
export async function readVaultContext(
  input: Readonly<{
    /** The Folder the Launchpad serves, or the hosted operator's Folder. */
    folder: string | undefined;
    platform: string;
    /** The process's home: it must be the declared operator's. */
    home: string | undefined;
    sources?: HostedOperatorSources | undefined;
    /** Where the accounts' custody is (`VaultHost.directory`): a 0197
     * pilot's is looked at there. */
    directory: VaultHost["directory"];
    /** Where a personal Environment records the Bitwarden its person
     * connected (`VaultHost.connection`). */
    connection: string;
  }>,
): Promise<
  VaultContext | HostPilotContext | VaultUnsupported | VaultNeedsConnection
> {
  if (input.platform !== "linux" || input.folder === undefined)
    return unsupported("workstation");
  const folder = input.folder;
  let preset: keyof typeof presetKinds;
  try {
    await inspectOwnedDirectory(folder);
    const state = join(folder, ".lazurio");
    preset = await withFolderReadLock(state, async () => {
      const { preferences } = await readFolderState(state);
      return preferences.preset.name;
    });
  } catch {
    return unsupported("folder-unreadable");
  }
  // The vault's rules follow the preset's kind, not the words people read:
  // Služby serveru (root decision 0209) have the Team preset, so, as in a
  // Team Environment, their vault adds and removes no person until a live
  // answer of who may enter exists (DEV-6631 C4).
  const kind = presetKinds[preset];
  if (kind === "workstation") return unsupported("workstation");
  const sources = input.sources ?? {
    handover: productionMachineContextSource,
    operator: readLinuxOperator,
  };
  let handover: Awaited<ReturnType<typeof readMachineContext>>["context"];
  try {
    ({ context: handover } = await readMachineContext(sources.handover));
  } catch (error) {
    return unsupported(
      error instanceof MachineContextError &&
        error.code === "machine-context-missing"
        ? "handover-missing"
        : "handover-unreadable",
    );
  }
  try {
    const operator = await sources.operator();
    bindMachineOperator(handover, operator);
    if (input.home !== operator.homedir) return unsupported("not-operator");
  } catch (error) {
    return unsupported(
      error instanceof MachineContextError &&
        error.code === "machine-operator-mismatch"
        ? "not-operator"
        : "handover-unreadable",
    );
  }
  // A public Environment's vault is a Team Environment's, whatever preset
  // its Folder recorded (Team, or the Work an earlier adoption recorded):
  // the Try overlay's `shownKind` (decision F55's addendum of 2026-10-20,
  // point 6, as plan DEV-6668 slice 6 completes it). Every visitor shares
  // it, so it adds and removes nobody, and nothing speaks of a visitor's
  // own place in it (#499).
  const environment = (visitorPreset(handover)?.shownKind ??
    kind) as VaultEnvironmentKind;
  const own = vaultContextOf({ handover, environment });
  if (own.kind !== "unsupported") return own;
  // No vault named yet: an Environment connected the 0197 way keeps reading
  // its collection until its handover names its own vault.
  const pilot = pilotContextOf({ handover, environment });
  const owner = personalOwnerName(handover.owner);
  if (environment !== "personal" || owner === null) return pilot ?? own;
  return personalVaultContext({
    handover,
    owner,
    own,
    pilot,
    directory: input.directory,
    connection: input.connection,
  });
}

/**
 * A personal Environment whose handover names no vault (root decision 0203
 * point 7): its person's own Bitwarden, as its connection records it; its
 * connected 0197 pilot as before, offering its person the connection that
 * ends it (`personalVault`), until a record says that the pilot ended (F53's
 * addendum of 2026-12-03); or waiting for its person. A record
 * that does not read is `connection-unreadable`, never the pilot.
 */
export async function personalVaultContext(
  input: Readonly<{
    handover: MachineContext;
    /** The handover owner's name (`personalOwnerName`). */
    owner: string;
    /** What the handover itself answers: no vault. */
    own: VaultUnsupported;
    /** Where a 0197 pilot's account would be, or null. */
    pilot: PilotContext | null;
    directory: VaultHost["directory"];
    connection: string;
  }>,
): Promise<
  VaultContext | HostPilotContext | VaultUnsupported | VaultNeedsConnection
> {
  const { handover, owner, own, pilot } = input;
  let record: ConnectionRecord | null;
  try {
    record = await readConnectionRecord(input.connection);
  } catch {
    return unsupported("connection-unreadable");
  }
  if (record !== null && record.connection !== null)
    return (
      personalVaultContextOf({ handover, connection: record.connection }) ?? own
    );
  if (
    record?.pilotEnded !== true &&
    pilot !== null &&
    (await pilotConnected(input.directory, pilot))
  )
    return Object.freeze({ ...pilot, personalVault: personalVaultName(owner) });
  return Object.freeze({
    kind: "needs-connection",
    name: personalVaultName(owner),
  });
}

/** "Používají agenti" on for the vault in one Folder, at its current
 * revision (decision F53): the change the switch itself makes, refused as
 * the switch is where this Environment does not offer the vault or its
 * Organization does not allow it (`enableToolForAgents`). */
export async function enableVaultForAgents(folder: string): Promise<void> {
  await enableToolForAgents(folder, vaultToolName);
}

/** The vault of this process: its home, its install base and `~/.local/bin`,
 * its PATH for bw, and the Folder the context is read from, which is also
 * the one whose agents' switch the vault turns on once it is ready. */
export function processVaultHost(
  input: Readonly<{
    folder: () => Promise<string | undefined>;
    env: Readonly<Record<string, string | undefined>>;
    platform: string;
    arch?: string | undefined;
    run: ToolRunner;
    journal?: ((entry: VaultJournalEntry) => void) | undefined;
    sources?: HostedOperatorSources | undefined;
  }>,
): VaultHost {
  const home =
    input.env.HOME !== undefined && isAbsolute(input.env.HOME)
      ? input.env.HOME
      : undefined;
  const base =
    home === undefined
      ? undefined
      : resolveInstallBase({
          platform: input.platform,
          env: input.env,
          homedir: home,
        });
  const directory = (host: string, key: string) =>
    vaultStateDirectory(host, key, home ?? "/nonexistent", input.env);
  const connection = connectionDirectory(home ?? "/nonexistent", input.env);
  return Object.freeze({
    async context() {
      if (home === undefined || base === undefined)
        return unsupported("workstation");
      let folder: string | undefined;
      try {
        folder = await input.folder();
      } catch {
        return unsupported("handover-unreadable");
      }
      return readVaultContext({
        folder,
        platform: input.platform,
        home,
        sources: input.sources,
        directory,
        connection,
      });
    },
    directory,
    connection,
    base: base ?? "/nonexistent",
    bin: join(home ?? "/nonexistent", ".local", "bin"),
    home: home ?? "/nonexistent",
    path: input.env.PATH,
    platform: input.platform,
    arch: input.arch ?? process.arch,
    run: input.run,
    // Read and measured on Linux, where every Environment with a vault is.
    ...(input.platform === "linux" ? { connect: connectBw } : {}),
    journal: input.journal,
    async enableForAgents() {
      const folder = await input.folder();
      if (folder !== undefined) await enableVaultForAgents(folder);
    },
  });
}
