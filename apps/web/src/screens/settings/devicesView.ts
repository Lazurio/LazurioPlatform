import type { ConnectionsOverview } from "@lazurio/platform/connections/pairing";
import type { ComputerItem } from "@lazurio/platform/launchpad/computers-panel";
import {
  offersRestart,
  offersSignIn,
} from "@lazurio/platform/launchpad/connections-view";

/** What the row of the phone says: that one can be paired, or why not. */
export type PhoneState =
  | "ready"
  | "sign-in"
  | "organization-ai"
  | "team"
  | "old-codex"
  | "restart"
  | "unavailable";

export function phoneState(overview: ConnectionsOverview): PhoneState {
  if (overview.state === "ready") return "ready";
  if (offersSignIn(overview)) return "sign-in";
  if (overview.state === "team" || overview.state === "organization-ai")
    return overview.state;
  if (offersRestart(overview)) return "restart";
  return overview.reason === "unsupported" ? "old-codex" : "unavailable";
}

export type ComputerState = "connected" | "updating" | "disconnected";

export const computerState = ({
  connected,
  updating,
}: Pick<ComputerItem, "connected" | "updating">): ComputerState =>
  connected ? "connected" : updating ? "updating" : "disconnected";
