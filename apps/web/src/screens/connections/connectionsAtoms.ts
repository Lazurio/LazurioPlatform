import type { ApplicationCard } from "@lazurio/platform/integrations/applications";
import type { IntegrationsOverview } from "@lazurio/platform/integrations/model";
import {
  parseApplications,
  parseIntegrations,
} from "@lazurio/platform/launchpad/integrations-view";
import { Atom } from "effect/reactivity";
import { askLaunchpad, launchpadAtom } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { Field } from "./connectionsView";

// The Launchpad keeps a reading for a moment; the person's own check asks the
// sources again.
let fresh = false;

/** The apps, their accounts and the custom servers of this Environment. */
export const overviewAtom = launchpadAtom(
  "connections:overview",
  async (signal): Promise<IntegrationsOverview> => {
    const path = fresh ? "/api/integrations?refresh=1" : "/api/integrations";
    fresh = false;
    const response = await askLaunchpad(path, { signal });
    const overview = response.ok
      ? parseIntegrations(await response.json())
      : null;
    if (overview === null) throw new Error("The connections were not read");
    return overview;
  },
);

/** The Organization's Applications the person may use, and whether agents do:
 * a reading of its own, for it asks each Application. */
export const applicationsAtom = launchpadAtom(
  "connections:applications",
  async (signal): Promise<readonly ApplicationCard[]> => {
    const response = await askLaunchpad("/api/integrations/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list" }),
      signal,
    });
    const applications = response.ok
      ? parseApplications(await response.json())
      : null;
    if (applications === null)
      throw new Error("The Applications were not read");
    return applications;
  },
);

/** Reads everything again from its sources. */
export function checkAgain() {
  fresh = true;
  appAtomRegistry.refresh(overviewAtom);
  appAtomRegistry.refresh(applicationsAtom);
}

// The search and the field are no places: they last while the screen is open,
// so that the way back from an app leads to the same list.
export const searchAtom = Atom.make("").pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:search"),
);
export const fieldAtom = Atom.make<Field | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:field"),
);
