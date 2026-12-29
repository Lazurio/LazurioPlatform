import {
  moduleResultMessage,
  offersDevelopment,
  parseModuleResult,
} from "@lazurio/platform/launchpad/module-view";
import type {
  ModuleAnswer,
  ModuleBlocked,
} from "@lazurio/platform/modules/module-operations";
import { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";
import { launchpadAtom } from "~/host/launchpad";
import {
  ask,
  type Reading,
  readAgain,
  taken,
  useReading,
} from "../settings/readings";
import type { Copy } from "./appsView";

type Result = ModuleAnswer | ModuleBlocked;

/** An app's status under its operations' address (`moduleOperations`). */
const statusAtom = Atom.family((operations: string) =>
  launchpadAtom(`apps:status:${operations}`, async (signal) =>
    taken(
      parseModuleResult((await ask(`${operations}/status`, { signal })).value),
    ),
  ),
);

/** How often an app on its way somewhere is asked how far it is. */
const settleMs = 1500;
/** A start may first install what the app needs and build it. */
const actMs = 15 * 60_000;
const onTheWay = (status: Result) =>
  status.kind === "module" &&
  (status.state === "starting" ||
    status.state === "stopping" ||
    (status.state === "running" && !status.healthy) ||
    status.build?.building != null);

export type AppAction = "start" | "stop" | "development";

export type AppState = Readonly<{
  status: Reading<Result>;
  busy: boolean;
  /** What the last action did, in words. */
  message: string | null;
  /** The last action was not done. */
  refused: boolean;
  /** The last start asks for the development version instead (F58). */
  development: boolean;
  act: (action: AppAction) => Promise<void>;
}>;

const idle = { busy: false, message: null, refused: false, development: false };

/** How an app is and what starts and stops it, over the Launchpad's own
 * lifecycle (src/launchpad/module-view.ts). */
export function useAppState(operations: string, copy: Copy): AppState {
  const atom = statusAtom(operations);
  const status = useReading(atom);
  const [last, setLast] = useState<
    Omit<AppState, "status" | "act" | "message"> & { message: string | null }
  >(idle);
  const value = status.state === "read" ? status.value : null;
  // Each answer is a new value, so an app still on its way is asked again.
  useEffect(() => {
    if (value === null || !onTheWay(value)) return;
    const timer = setTimeout(() => void readAgain(atom), settleMs);
    return () => clearTimeout(timer);
  }, [value, atom]);
  const act = async (action: AppAction) => {
    if (last.busy) return;
    setLast({ ...idle, busy: true, message: copy.moduleBusy });
    const verb = action === "stop" ? "stop" : "start";
    const body = action === "development" ? { dev: true } : {};
    const signal = AbortSignal.timeout(actMs);
    const result = await ask(`${operations}/${verb}`, { body, signal }).then(
      (answer) => parseModuleResult(answer.value),
      () => null,
    );
    await readAgain(atom);
    setLast({
      busy: false,
      message: moduleResultMessage(result, copy),
      refused: result === null || result.kind === "blocked",
      development: offersDevelopment(result),
    });
  };
  return { status, ...last, act };
}
