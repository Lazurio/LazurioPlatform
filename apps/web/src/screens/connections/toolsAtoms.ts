import type {
  ExecutorPhase,
  ExecutorStatus,
} from "@lazurio/platform/executor/flow";
import {
  parseExecutorSettingUp,
  parseExecutorStatus,
} from "@lazurio/platform/launchpad/executor-view";
import { parseToolsOverview } from "@lazurio/platform/launchpad/tools-view";
import { launchpadAtom } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { ask } from "./step/attempts";

// The Launchpad keeps who is signed in for a minute; a check asks the tools.
let fresh = false;

/** The tools of this Environment, with who is signed in to each. */
export const toolsAtom = launchpadAtom("connections:tools", async (signal) => {
  const overview = parseToolsOverview(
    await ask(
      "/api/tools/status",
      { signIn: true, ...(fresh ? { fresh } : {}) },
      signal,
    ),
  );
  if (overview === null) throw new Error("The tools were not read");
  if (!signal.aborted) fresh = false;
  return overview;
});

/** How Executor stands, or what its setup does now, whoever started it. */
export type ExecutorReading = Readonly<{
  status: ExecutorStatus | null;
  phase: ExecutorPhase | null;
}>;

export const executorAtom = launchpadAtom(
  "connections:executor",
  async (signal): Promise<ExecutorReading> => {
    const answer = await ask("/api/tools/executor/status", {}, signal);
    const phase = parseExecutorSettingUp(answer)?.phase ?? null;
    const status = parseExecutorStatus(answer);
    if (phase === null && status === null)
      throw new Error("Executor was not read");
    return { status, phase };
  },
);

/** Reads them again after a change here, which the Launchpad knows of. */
export function readTools() {
  appAtomRegistry.refresh(toolsAtom);
  appAtomRegistry.refresh(executorAtom);
}

/** Asks every tool again. */
export function checkTools() {
  fresh = true;
  readTools();
}
