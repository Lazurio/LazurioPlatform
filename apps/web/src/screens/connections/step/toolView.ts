import type { messages } from "@lazurio/platform/launchpad/messages";
import {
  type CuratedActions,
  curatedActions,
  type LoginView,
  nextNotes,
  nextSelection,
  parseToolsOverview,
} from "@lazurio/platform/launchpad/tools-view";
import type { ToolOverview } from "@lazurio/platform/tools/overview";

// Pure rules of a tool's step: what the Launchpad's reading of its tools
// (`/api/tools/status`, `curatedActions`) asks of the person next.

type Copy = ReturnType<typeof messages>;

export type ToolStart =
  | Readonly<{ kind: "unread" | "not-offered" }>
  /** Signed in, or nobody may sign in to it here (a Team's GitHub). */
  | Readonly<{ kind: "manage"; tool: ToolOverview; actions: CuratedActions }>
  | Readonly<{
      kind: "sign-in";
      install: boolean;
      /** The accounts here are the whole Team's, which is said first. */
      shared: boolean;
    }>;

export function toolStart(value: unknown, name: string, copy: Copy): ToolStart {
  const overview = parseToolsOverview(value);
  const tool = overview?.tools.find((each) => each.name === name);
  if (overview === null || tool === undefined) return { kind: "unread" };
  if (!tool.offered) return { kind: "not-offered" };
  const shared = overview.sharedEnvironment;
  const actions = curatedActions(tool, copy, shared);
  const { primary } = actions;
  if (primary?.mode === "install" || primary?.mode === "login")
    // An unknown sign-in may be there: nobody says it is not.
    return primary.mode === "login" && tool.signIn?.state === "unknown"
      ? { kind: "unread" }
      : { kind: "sign-in", install: primary.mode === "install", shared };
  return { kind: "manage", tool, actions };
}

/** What switches a tool on or off for the agents: the whole next selection
 * at the revision it was read at. The Launchpad then keeps the notes of the
 * tools that stay on; `note` is one that comes back with the tool. "kept": it
 * stands so already, or nobody switches it; null: the reading says nothing. */
export function toolSwitch(
  value: unknown,
  name: string,
  on: boolean,
  note?: string,
):
  | Readonly<{
      expectedRevision: number;
      tools: readonly string[];
      notes?: Readonly<Record<string, string>>;
    }>
  | "kept"
  | null {
  const overview = parseToolsOverview(value);
  const tool = overview?.tools.find((each) => each.name === name);
  if (overview === null || tool === undefined) return null;
  return tool.tier === "required" || tool.enabled === on
    ? "kept"
    : {
        expectedRevision: overview.revision,
        tools: nextSelection(overview.tools, name, on),
        ...(on && note !== undefined
          ? { notes: nextNotes(overview.tools, name, note) }
          : {}),
      };
}

/** Whether a sign-in may be left as it ended: everything it does is done. */
export const wholly = (end: LoginView): boolean =>
  end.kind === "signed-in" &&
  (end.tool !== "gh" || end.ssh?.state === "linked") &&
  (end.gitIdentity === undefined ||
    end.gitIdentity.state === "present" ||
    (end.gitIdentity.state === "set" &&
      end.gitIdentity.incomplete === undefined));
