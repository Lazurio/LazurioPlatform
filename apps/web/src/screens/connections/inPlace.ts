import type { AppTool } from "@lazurio/platform/integrations/path";
import {
  executorPollMs,
  parseExecutorSettingUp,
  parseExecutorStatus,
} from "@lazurio/platform/launchpad/executor-view";
import { composioUpdated } from "@lazurio/platform/launchpad/integrations-view";
import { parseToolsOverview } from "@lazurio/platform/launchpad/tools-view";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { checkAgain } from "./connectionsAtoms";
import { ask } from "./step/attempts";
import { toolSwitch } from "./step/toolView";
import { noteChange, recordedNote } from "./toolNote";
import { changeNote, heldNote } from "./toolNotes";
import { readTools } from "./toolsAtoms";

// What the screen does right where it stands, for it is no secret and gives
// nobody access: a tool's update or setup, whether agents use it, and the
// ChatGPT apps of Codex.

export type Doing =
  | "chatgpt-apps"
  | `${"update" | "install" | "setup" | "agents" | "note"} ${string}`;
/** What came of it; `name` is what it was done with. */
export type Outcome = Readonly<{
  kind: "updated" | "update-failed" | "setup-failed" | "change-failed";
  name: string;
}>;

/** What runs now. */
export const doingAtom = Atom.make<Doing | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:doing"),
);
/** What the last one came to, where a person has to hear it. */
export const outcomeAtom = Atom.make<Outcome | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:outcome"),
);

const updateMs = 660_000;

const kindOf = (value: unknown): unknown =>
  (value as Readonly<{ kind?: unknown }> | null)?.kind;

/** The revision an update of the tools made; null where it made none. */
function updatedTo(answer: unknown): number | null {
  const { kind, revision } = (answer ?? {}) as Readonly<{
    kind?: unknown;
    revision?: unknown;
  }>;
  return kind === "updated" && typeof revision === "number" ? revision : null;
}

async function run(
  doing: Doing,
  name: string,
  failed: Outcome["kind"],
  what: () => Promise<Outcome["kind"] | null>,
) {
  if (appAtomRegistry.get(doingAtom) !== null) return;
  appAtomRegistry.set(outcomeAtom, null);
  appAtomRegistry.set(doingAtom, doing);
  const kind = await what().catch(() => failed);
  readTools();
  appAtomRegistry.set(outcomeAtom, kind === null ? null : { kind, name });
  appAtomRegistry.set(doingAtom, null);
  checkAgain();
}

/** Installs the build of the tool that Lazurio stands by. */
export const updateTool = (tool: string, name: string) =>
  run(`update ${tool}`, name, "update-failed", async () =>
    composioUpdated(
      await ask("/api/tools/upgrade", { tool }, AbortSignal.timeout(updateMs)),
    )
      ? "updated"
      : "update-failed",
  );

/** Installs a tool nobody signs in to here: a Team's GitHub. */
export const installTool = (tool: string, name: string) =>
  run(`install ${tool}`, name, "setup-failed", async () => {
    const answer = await ask(
      "/api/tools/install",
      { tool },
      AbortSignal.timeout(updateMs),
    );
    const kind = kindOf(answer);
    return kind === "installed" || kind === "already-installed"
      ? null
      : "setup-failed";
  });

/** Installs, updates or repairs Executor: the Launchpad's one setup, joined
 * where it runs already. */
export const setUpExecutor = (name: string) =>
  run("setup executor", name, "setup-failed", async () => {
    let answer = await ask("/api/tools/executor/setup", {});
    for (;;) {
      const under = parseExecutorSettingUp(answer);
      if (under === null) break;
      await new Promise((over) => setTimeout(over, executorPollMs));
      answer = await ask("/api/tools/executor/setup", { job: under.job });
    }
    return parseExecutorStatus(answer)?.state === "running"
      ? null
      : "setup-failed";
  });

/** Lets the agents use a tool, or not. The Launchpad forgets the note on a
 * tool that is switched off; switched on again here, it has it back. */
export const letAgentsUse = (tool: string, name: string, on: boolean) =>
  run(`agents ${tool}`, name, "change-failed", async () => {
    const reading = await ask("/api/tools/status", {});
    const next = toolSwitch(reading, tool, on, heldNote(tool));
    if (next === null) return "change-failed";
    if (next === "kept") return null;
    if (!on) changeNote(tool, { held: recordedNote(reading, tool) });
    const kind = kindOf(await ask("/api/tools/update", next));
    if (kind !== "updated" && kind !== "unchanged") return "change-failed";
    // It comes back once: one removed later stays removed.
    if (on) changeNote(tool, { held: undefined });
    return null;
  });

/** As the Launchpad refuses what was asked over an older reading. */
const stale = { kind: "blocked", reason: "stale-revision" };

/** Saves the note on a tool over the one the person saw (`before`), an empty
 * one removes it. What they wrote stays until it is saved. */
export const saveNote = (
  tool: string,
  name: string,
  before: string,
  note: string,
  undo = false,
) =>
  run(`note ${tool}`, name, "change-failed", async () => {
    changeNote(tool, { said: undefined });
    const said = { note, before, undo };
    const change = noteChange(
      await ask("/api/tools/status", {}).catch(() => null),
      tool,
      before,
      note,
    );
    if (change.kind === "unread") {
      changeNote(tool, { said: { ...said, answer: "unsent" } });
      return null;
    }
    if (change.kind !== "send") {
      changeNote(tool, {
        known: change.known,
        ...(change.kind === "same"
          ? { draft: undefined }
          : { said: { ...said, answer: stale } }),
      });
      return null;
    }
    const answer = await ask("/api/tools/update", change.request).catch(
      () => null,
    );
    const revision = updatedTo(answer);
    changeNote(tool, {
      said: { ...said, answer },
      ...(revision === null
        ? {}
        : { known: { note, revision }, draft: undefined }),
    });
    return null;
  });

export const allowChatgptApps = (allowed: boolean) =>
  run("chatgpt-apps", "", "change-failed", async () => {
    const answer = (await ask("/api/integrations/chatgpt-apps", {
      allowed,
    })) as Readonly<{ change?: unknown }> | null;
    return answer?.change === undefined ? "change-failed" : null;
  });

/** What an agent is told to set this tool up; null where it is not known. */
export async function agentPrompt(tool: AppTool): Promise<string | null> {
  const overview = parseToolsOverview(await ask("/api/tools/status", {}));
  return overview?.tools.find(({ name }) => name === tool)?.prompt ?? null;
}
