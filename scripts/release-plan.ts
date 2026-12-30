import {
  type UpdateTarget,
  updateTargets,
  versionOfTag,
} from "../src/update/identity";

/** What `.github/workflows/release.yml` builds for a tag, printed as the
 * outputs of its first job:
 *
 *   bun run scripts/release-plan.ts "$GITHUB_REF" >> "$GITHUB_OUTPUT"
 *
 * Every tag, a Ring 0 preview included, is built for every supported target.
 * Each executable is built on a runner of its own target, so it is run and
 * asked for its identity before it is uploaded. */
const runners: Readonly<Record<UpdateTarget, string>> = {
  "linux-arm64": "ubuntu-24.04-arm",
  "linux-x64": "ubuntu-24.04",
};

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
      include: updateTargets.map((target) => ({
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
