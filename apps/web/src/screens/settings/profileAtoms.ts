import { launchpadAtom } from "~/host/launchpad";
import { parseProfile } from "./profileView";
import { ask, taken } from "./readings";

/** The Environment's profile: how agents work here and with what they
 * write. */
export const profileAtom = launchpadAtom("settings:profile", async (signal) => {
  const { ok, value } = await ask("/api/profile", { body: {}, signal });
  return taken(ok ? parseProfile(value) : null);
});
