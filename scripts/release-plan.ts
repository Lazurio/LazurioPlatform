import {
  isProductVersion,
  type UpdateTarget,
  updateTargets,
  versionOfTag,
} from "../src/update/identity";

/** What `.github/workflows/release.yml` builds for a tag (docs/release-cycle.md
 * "The Ring 0 preview"), printed as the outputs of its first job:
 *
 *   bun run scripts/release-plan.ts "$GITHUB_REF" >> "$GITHUB_OUTPUT"
 *
 * A Ring 0 preview, `vX.Y.Z-preview.N`, is for the example Environments, which
 * are Linux: it is built for Linux only and never waits for a macOS runner.
 * Every other tag, the release candidate `vX.Y.Z-rc.N` and the final
 * `vX.Y.Z` included, is built for every supported target. A preview cannot
 * become a final release: the gates of the final tag read `-rc.N` alone.
 */
const previewPattern = /^\d+\.\d+\.\d+-preview\.(0|[1-9]\d*)$/;

export const isPreviewVersion = (version: string) =>
  isProductVersion(version) && previewPattern.test(version);

/** Each executable is built on a runner of its own target, so it is run and
 * asked for its identity before it is uploaded. */
const runners: Readonly<Record<UpdateTarget, string>> = {
  "darwin-arm64": "macos-15",
  "linux-arm64": "ubuntu-24.04-arm",
  "linux-x64": "ubuntu-24.04",
};

/** The targets a release of `version` consists of: the build matrix and the
 * manifest (`scripts/release-manifest.ts`) both read this one list. */
export const releaseTargets = (version: string): readonly UpdateTarget[] =>
  isPreviewVersion(version)
    ? updateTargets.filter((target) => target.startsWith("linux-"))
    : updateTargets;

export function releasePlan(ref: string) {
  const tag = ref.replace(/^refs\/tags\//, "");
  const version = versionOfTag(tag);
  if (version === undefined || ref !== `refs/tags/${tag}`)
    throw new Error(
      "Not a release tag: expected vMAJOR.MINOR.PATCH[-prerelease]",
    );
  return Object.freeze({
    tag,
    version,
    prerelease: version.includes("-"),
    matrix: {
      include: releaseTargets(version).map((target) => ({
        target,
        os: runners[target],
      })),
    },
  });
}

if (import.meta.main) {
  try {
    const plan = releasePlan(process.argv[2] ?? "");
    console.log(`tag=${plan.tag}
version=${plan.version}
prerelease=${plan.prerelease}
matrix=${JSON.stringify(plan.matrix)}`);
  } catch (error) {
    console.error(`::error::${(error as Error).message}`);
    process.exit(1);
  }
}
