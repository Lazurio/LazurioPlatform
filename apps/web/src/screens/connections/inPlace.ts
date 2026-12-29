import type { AppTool } from "@lazurio/platform/integrations/path";
import { composioUpdated } from "@lazurio/platform/launchpad/integrations-view";
import { parseToolsOverview } from "@lazurio/platform/launchpad/tools-view";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { checkAgain } from "./connectionsAtoms";
import { ask } from "./step/attempts";
import { toolSwitch } from "./step/toolView";

// What the screen does right where it stands, for it is no secret and gives
// nobody access: an update of Composio, a tool the agents may use, and the
// ChatGPT apps of Codex.

export type Doing = "composio-update" | "composio-on" | "chatgpt-apps";
export type Outcome = "updated" | "update-failed" | "change-failed";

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

async function run(doing: Doing, what: () => Promise<Outcome | null>) {
  if (appAtomRegistry.get(doingAtom) !== null) return;
  appAtomRegistry.set(outcomeAtom, null);
  appAtomRegistry.set(doingAtom, doing);
  const outcome = await what().catch(
    (): Outcome =>
      doing === "composio-update" ? "update-failed" : "change-failed",
  );
  appAtomRegistry.set(outcomeAtom, outcome);
  appAtomRegistry.set(doingAtom, null);
  checkAgain();
}

export const updateComposio = () =>
  run("composio-update", async () =>
    composioUpdated(
      await ask(
        "/api/tools/upgrade",
        { tool: "composio" },
        AbortSignal.timeout(updateMs),
      ),
    )
      ? "updated"
      : "update-failed",
  );

const kindOf = (value: unknown): unknown =>
  (value as Readonly<{ kind?: unknown }> | null)?.kind;

/** Lets the agents use Composio, which is signed in already. */
export const letAgentsUseComposio = () =>
  run("composio-on", async () => {
    const next = toolSwitch(
      await ask("/api/tools/status", {}),
      "composio",
      true,
    );
    if (next === null) return "change-failed";
    if (next === "kept") return null;
    const kind = kindOf(await ask("/api/tools/update", next));
    return kind === "updated" || kind === "unchanged" ? null : "change-failed";
  });

export const allowChatgptApps = (allowed: boolean) =>
  run("chatgpt-apps", async () => {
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
