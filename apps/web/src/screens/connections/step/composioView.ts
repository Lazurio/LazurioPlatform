import {
  type LoginView,
  parseToolsOverview,
} from "@lazurio/platform/launchpad/tools-view";
import type { ComposioHeld } from "@lazurio/platform/tools/overview";

// What Composio's sign-in on the step page starts from and how it ends: the
// Launchpad's readings of its tools and sessions (src/tools/login.ts), as the
// one thing the page does next.

/** Why Composio's sign-in cannot go on, for the page's words. */
export type ComposioTrouble =
  /** Its state could not be read: nobody says it is signed out. */
  | "unread"
  /** Its organization is the Organization's, which is not here yet, or whose
   * name cannot be read (decision F42). */
  | ComposioHeld
  | "not-allowed"
  | "install"
  | "busy"
  | "expired"
  | "over"
  /** Composio was not reached to check the sign-in stored here. */
  | "unchecked"
  | "failed";

export type ComposioStart =
  | Readonly<{ kind: "install"; shared: boolean }>
  /** `again`: Composio refuses the sign-in there was. */
  | Readonly<{ kind: "sign-in"; shared: boolean; again: boolean }>
  /** Signed in: only its organization is left to check. */
  | Readonly<{ kind: "signed-in" }>
  /** Signed in, but agents may not use it: its switch is off. */
  | Readonly<{ kind: "off" }>
  | Readonly<{ kind: "trouble"; why: ComposioTrouble }>;

/** The first thing to do, from a live reading of the tools. */
export function composioStart(value: unknown): ComposioStart {
  const overview = parseToolsOverview(value);
  const tool = overview?.tools.find(({ name }) => name === "composio");
  if (overview === null || tool === undefined)
    return { kind: "trouble", why: "unread" };
  if (tool.organization?.allowed === false || !tool.offered)
    return { kind: "trouble", why: "not-allowed" };
  if (tool.held !== undefined) return { kind: "trouble", why: tool.held };
  const shared = overview.sharedEnvironment;
  if (!tool.installed) return { kind: "install", shared };
  switch (tool.signIn?.state) {
    case "signed-in":
      return { kind: tool.enabled ? "signed-in" : "off" };
    case "signed-out":
      return { kind: "sign-in", shared, again: tool.signIn.lapsed === true };
    default:
      return { kind: "trouble", why: "unread" };
  }
}

/** Why a sign-in that ended did not sign in; null for one that did or waits. */
export function composioEnd(state: LoginView): ComposioTrouble | null {
  switch (state.kind) {
    case "pending":
    case "signed-in":
      return null;
    case "expired":
      return "expired";
    case "blocked":
      return state.reason === "organization-absent" ||
        state.reason === "organization-unreadable"
        ? state.reason
        : "failed";
    case "failed":
      return state.reason === "sign-in-unread" ? "unchecked" : "failed";
    default:
      return "over";
  }
}

/** What an installation came to; null where the sign-in may follow. */
export function composioInstalled(value: unknown): ComposioTrouble | null {
  const { kind, reason } = (value ?? {}) as Record<string, unknown>;
  return kind === "installed" || kind === "already-installed"
    ? null
    : kind === "blocked" && reason === "busy"
      ? "busy"
      : "install";
}
