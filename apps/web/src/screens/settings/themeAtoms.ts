import { parseThemeAnswer } from "@lazurio/platform/launchpad/theme-view";
import { launchpadAtom } from "~/host/launchpad";
import { ask, taken } from "./readings";

/** The Environment's theme and the ones it may take. */
export const themeAtom = launchpadAtom("settings:theme", async (signal) => {
  const { ok, value } = await ask("/api/theme", { signal });
  return taken(ok ? parseThemeAnswer(value) : null);
});
