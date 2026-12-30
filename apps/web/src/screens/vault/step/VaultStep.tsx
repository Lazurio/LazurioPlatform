import { ConnectStep } from "./ConnectStep";
import { DisconnectStep } from "./DisconnectStep";
import { InviteStep } from "./InviteStep";
import { RequestStep } from "./RequestStep";
import type { VaultStepPlace } from "./stepView";

/** One step of the vault. Each does what the Launchpad's own page of the
 * vault does, over the same API and the same rules (`vault-page-view.ts`,
 * `vault-requests-view.ts`). */
export function VaultStep({ place }: Readonly<{ place: VaultStepPlace }>) {
  switch (place.kind) {
    case "connect":
      return <ConnectStep />;
    case "invite":
      return <InviteStep />;
    case "disconnect":
      return <DisconnectStep />;
    case "request":
      return <RequestStep id={place.id} />;
  }
}
