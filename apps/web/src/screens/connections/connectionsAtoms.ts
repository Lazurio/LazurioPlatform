import type { IntegrationsOverview } from "@lazurio/platform/integrations/model";
import {
  type ComposioTrip,
  composioTrip,
  parseIntegrations,
} from "@lazurio/platform/launchpad/integrations-view";
import { Atom } from "effect/reactivity";
import { askLaunchpad, launchpadAtom } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  type Application,
  type Field,
  readApplications,
} from "./connectionsView";

// The Launchpad keeps a reading for a minute. A check asks the sources again,
// and so does every reading after it until one succeeds: the kept one is
// older than the check.
let fresh = false;

/** The apps, their accounts and the custom servers of this Environment. */
export const overviewAtom = launchpadAtom(
  "connections:overview",
  async (signal): Promise<IntegrationsOverview> => {
    const path = fresh ? "/api/integrations?refresh=1" : "/api/integrations";
    const response = await askLaunchpad(path, { signal });
    const overview = response.ok
      ? parseIntegrations(await response.json())
      : null;
    if (overview === null) throw new Error("The connections were not read");
    if (!signal.aborted) fresh = false;
    return overview;
  },
);

/** The Organization's Applications the person may use, and whether agents do:
 * a reading of its own, for it asks each Application. */
export const applicationsAtom = launchpadAtom(
  "connections:applications",
  async (signal): Promise<readonly Application[]> => {
    const response = await askLaunchpad("/api/integrations/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list" }),
      signal,
    });
    const applications = response.ok
      ? readApplications(await response.json())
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

/** When the person last came back from a page this screen opened in a tab of
 * its own; null before that. What was read earlier may no longer be true. */
export const returnedAtom = Atom.make<number | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:returned"),
);

/** Calls `back` when the person returns from a page this screen opened in a
 * tab of its own, once for each opening. */
export function watchReturn(back: () => void): () => void {
  const watch = new AbortController();
  const { signal } = watch;
  let trip: ComposioTrip = "idle";
  const step = (event: "opened" | "left" | "back") => {
    const next = composioTrip(trip, event);
    trip = next.trip;
    if (next.refresh) back();
  };
  // A link that leads out always opens one (`OwnTab`), a link to a place of
  // the screen (`PlaceLink`) with another button or a key held.
  const opened = (event: MouseEvent) => {
    const { target } = event;
    const link = target instanceof Element ? target.closest("a") : null;
    if (link === null) return;
    if (
      link.target === "_blank" ||
      event.type === "auxclick" ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      step("opened");
  };
  document.addEventListener("click", opened, { capture: true, signal });
  document.addEventListener("auxclick", opened, { capture: true, signal });
  document.addEventListener(
    "visibilitychange",
    () => step(document.visibilityState === "hidden" ? "left" : "back"),
    { signal },
  );
  window.addEventListener("blur", () => step("left"), { signal });
  window.addEventListener("focus", () => step("back"), { signal });
  return () => watch.abort();
}

// The search, the field and the opened part are no places: they last while
// the screen is open, so that the way back from an app leads to the same list.
export const searchAtom = Atom.make("").pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:search"),
);
export const fieldAtom = Atom.make<Field | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:field"),
);
/** Whether all the unverified apps are shown. */
export const wholeAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:whole"),
);
