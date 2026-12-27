import { isAbsolute, join } from "node:path";
import { buddyGeneration } from "../folder/machine-binding";
import { type PresetName, personalMemoryHere } from "../folder/presets";
import { readFolderState } from "../folder/read-state";
import { presetKinds } from "../launchpad/shell-document";
import { resolveOnPath, type ToolRunner } from "../tools/status";
import type { ProcessRunner } from "../update/self-check";
import { brainHttp, healthVersion } from "./admin";
import { brainHandoverMark } from "./at-start";
import { type ActiveWork, buddyGen4Turn } from "./buddy-turn";
import { coordinatorVault } from "./coordinator";
import { meaningUrl } from "./meaning-pin";
import { brainPaths, brainUrl } from "./pin";
import type { SetupHost } from "./setup";
import type { BrainContext } from "./status";
import type { VaultDeclaration } from "./vault";

// The production composition of the person's brain (plan LZD-0033 R11a):
// this process's home and user manager, on a Remote Environment on Linux
// whose declared operator this account is (the signal every Remote
// Environment convergence uses), and only where that Environment is a
// Personal one: a Work, Team or public Environment has no person's memory.
// The one other brain is a coordinator's own, where its folder switches it
// on (`./coordinator.ts`); no Buddy is there whose turn it would wait for.

/** Whether Buddy is idle, so the brain's server may stop for a moment.
 * Fail closed: only a confirmed answer counts. By the Environment's binding
 * (`buddyGeneration`): Buddy GEN4, a thread of the shared T3 Code, when no
 * turn of his thread runs, as T3 Code's agent CLI says (`./buddy-turn.ts`);
 * any other binding has no Buddy who could be busy. A binding that cannot be
 * read, or a T3 Code that does not answer, is busy. */
export async function buddyIdle(
  input: Readonly<{
    /** The binding's Buddy; `unreadable` where it could not be read. */
    generation: 4 | undefined | "unreadable";
    gen4Turn: () => Promise<ActiveWork>;
  }>,
): Promise<boolean> {
  if (input.generation === "unreadable") return false;
  if (input.generation === 4) return (await input.gen4Turn()) === "idle";
  return true;
}

export function processBrainHost(
  input: Readonly<{
    hostedFolder: () => Promise<string | undefined>;
    env: Readonly<Record<string, string | undefined>>;
    platform: string;
    run: ToolRunner;
    service: ProcessRunner;
  }>,
): SetupHost {
  const home =
    input.env.HOME !== undefined && isAbsolute(input.env.HOME)
      ? input.env.HOME
      : "/nonexistent";
  const unsupported = (
    reason: Extract<BrainContext, { kind: "unsupported" }>["reason"],
  ): BrainContext => Object.freeze({ kind: "unsupported", reason });
  const vault = {
    folder: join(home, "Lazurio"),
    gh: undefined as string | undefined,
    declaration: undefined as VaultDeclaration | undefined,
  };
  // Which Buddy the binding names, read with the context; until then, and
  // where it cannot be read, Buddy counts as busy.
  let generation: 4 | undefined | "unreadable" = "unreadable";
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.env))
    if (value !== undefined) env[name] = value;
  const idle = async () =>
    buddyIdle({
      generation,
      gen4Turn: async () =>
        buddyGen4Turn({
          run: input.run,
          t3:
            (await resolveOnPath("t3", input.env.PATH, input.platform)) ??
            join(home, ".local", "bin", "t3"),
          home,
          env,
        }),
    });
  return Object.freeze({
    async context(): Promise<BrainContext> {
      vault.gh = await resolveOnPath("gh", input.env.PATH, input.platform);
      if (input.platform !== "linux" || home === "/nonexistent")
        return unsupported("workstation");
      let folder: string | undefined;
      try {
        folder = await input.hostedFolder();
      } catch {
        return unsupported("handover-unreadable");
      }
      if (folder === undefined) return unsupported("workstation");
      if (folder !== join(home, "Lazurio")) return unsupported("not-operator");
      try {
        const { preferences } = await readFolderState(join(folder, ".lazurio"));
        const preset = preferences.preset.name;
        vault.declaration = undefined;
        // The gate of the person's memory, shared with the Folder's text.
        if (
          !Object.hasOwn(presetKinds, preset) ||
          !personalMemoryHere(preset as PresetName, preferences.machine)
        ) {
          const declared = await coordinatorVault(home, preferences.machine);
          if (declared.state === "none") return unsupported("not-personal");
          if (declared.state !== "declared")
            return unsupported("coordinator-vault");
          vault.declaration = declared;
        }
        generation = buddyGeneration(preferences.machine?.entry);
      } catch {
        // Not a verdict on the Environment: the Folder may be in the middle
        // of an update's refresh (#1214). The Launchpad's start runs setup
        // again after a pause.
        return unsupported("folder-unreadable");
      }
      return Object.freeze({ kind: "supported" });
    },
    paths: brainPaths(home),
    globalUnits: "/etc/systemd/user",
    handover: brainHandoverMark,
    health: () => healthVersion(brainHttp, brainUrl),
    meaning: async () => {
      const answer = await brainHttp("GET", `${meaningUrl}/health`);
      return answer !== null && answer.status === 200;
    },
    run: input.run,
    service: input.service,
    http: brainHttp,
    bun: join(home, ".local", "bin", "bun"),
    env: input.env,
    vault,
    idle,
    fetch: (url: string, init?: RequestInit) => fetch(url, init),
  });
}
