import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { acquireFileLock, type FileLock } from "../platform/flock";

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

/** One at a time for what the browser runs on: `install` and `update` while
 * they write its units and start it, and `lazurio browser build` from closing
 * the browser to its last check. Without it an agent's `lazurio update` would
 * start the browser in the middle of a copy of its profile. The kernel frees
 * the lock when its holder ends; the next one reads the truth again: the unit
 * says which build runs, and the profile is whole at every step. */
export async function lockBrowser(
  home: string,
  timeoutMs: number,
): Promise<FileLock> {
  const directory = browserDirectory(home);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  return acquireFileLock(join(directory, "build.lock"), {
    timeoutMs,
    pollMs: 100,
  });
}

/** The whole profile as it was before the browser became `build`, next to the
 * profile, so it has the same readers and goes with the browser's folder. */
export const profileCopyDirectory = (home: string, build: BrowserBuild) =>
  `${browserProfileDirectory(home)}-before-${build}`;
/** A copy that is not whole yet. */
export const unfinishedCopyDirectory = (home: string, build: BrowserBuild) =>
  `${profileCopyDirectory(home, build)}.partial`;
/** The profile a build that did not pass its checks leaves behind. */
export const failedProfileDirectory = (home: string) =>
  `${browserProfileDirectory(home)}-failed`;

/** A copy holds every sign-in of the Environment, so it goes on its own. */
export const profileCopyDays = 7;
const day = 86_400_000;

/** The whole copies next to the profile and for how many days each has been
 * there: since its rename into place, which Linux keeps as its change time. */
export async function profileCopies(
  home: string,
  now = Date.now(),
): Promise<readonly Readonly<{ path: string; days: number }>[]> {
  const found = await Promise.all(
    browserBuilds.map(async (build) => {
      const path = profileCopyDirectory(home, build);
      const entry = await stat(path).catch(() => null);
      return entry === null
        ? []
        : [{ path, days: Math.floor((now - entry.ctimeMs) / day) }];
    }),
  );
  return found.flat();
}

/** Under the lock: removes the copies whose days are over, and at once what a
 * change that was cut off left behind. */
export async function removeOldProfileCopies(
  home: string,
  now = Date.now(),
): Promise<void> {
  const old = (await profileCopies(home, now)).filter(
    (copy) => copy.days >= profileCopyDays,
  );
  for (const path of [
    failedProfileDirectory(home),
    ...browserBuilds.map((build) => unfinishedCopyDirectory(home, build)),
    ...old.map((copy) => copy.path),
  ])
    await rm(path, { recursive: true, force: true });
}
