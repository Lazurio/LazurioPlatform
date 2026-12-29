import { join } from "node:path";

/** The Environment browser's own folder, outside the Folder (which refuses
 * foreign entries) and outside the install base (product, not the person's
 * state). Wiping the whole of it is the hand-over's step when a Work
 * Environment passes to another person (0191 point 10). */
export const browserDirectory = (home: string) =>
  join(home, ".local", "share", "lazurio-browser");

/** The persistent profile: the Environment's sign-ins (0191 point 1). */
export const browserProfileDirectory = (home: string) =>
  join(browserDirectory(home), "profile");

/** Which Chrome the Environment browser is (F38's addenda of 2026-12-29):
 * `testing`, the newest Chrome for Testing agent-browser installed, or
 * `chrome`, the ordinary Chrome of Google's Ubuntu package, which the system
 * updates. */
export const browserBuilds = ["testing", "chrome"] as const;
export type BrowserBuild = (typeof browserBuilds)[number];
