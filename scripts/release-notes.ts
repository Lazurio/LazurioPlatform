import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isProductVersion, tagOf, versionOfTag } from "../src/update/identity";
import { compareVersions } from "../src/update/version";
import {
  isPrereleaseVersion,
  type ListedRelease,
  parseReleaseList,
} from "./release-gate";

/**
 * Release notes planning and formatting for final tags (#1217).
 *
 * A final tag `vX.Y.Z` carries the qualified candidate `vX.Y.Z-rc.N`'s tree
 * outside `qualification/` and `docs/evidence/`, while its commit sits on top
 * of the canary record's merge on `main` (which may follow later PRs not in
 * the candidate tree). Generating GitHub release notes against `vX.Y.Z`
 * therefore lists those unshipped post-RC PRs and walks past off-`main`
 * earlier final tags.
 *
 * Instead, final release notes are generated against `vX.Y.Z-rc.N` from the
 * previous published final release's qualified candidate tag (or the previous
 * final tag itself when it had no canary record), prefixed with one factual
 * provenance line naming the candidate tag, commit and canary record.
 */

export type FinalReleaseNotesPlan = Readonly<{
  /** Tag passed as `tag_name` to GitHub's `releases/generate-notes` API. */
  tag_name: string;
  /** Tag passed as `previous_tag_name`, or null when no prior final exists. */
  previous_tag_name: string | null;
  /** Highest published final release strictly below `version`, or null. */
  previous_final: string | null;
  /** Single-line provenance header prepended to the generated body. */
  header: string;
}>;

const COMMIT_SHA = /^[0-9a-f]{7,40}$/;

function assertFinalVersion(version: string): void {
  if (!isProductVersion(version) || isPrereleaseVersion(version)) {
    throw new Error(`Expected a final product version, got: ${version}`);
  }
}

function escapeRegExp(value: string): string {
  return value.replaceAll(".", "\\.");
}

function candidatePattern(version: string, suffix: string): RegExp {
  return new RegExp(
    `^v${escapeRegExp(version)}-rc\\.(0|[1-9][0-9]*)${suffix}$`,
  );
}

/**
 * Highest `v<version>-rc.<N>` candidate recorded among `canaryFiles`
 * (`qualification/canary/` entries), ordered numerically by `N`.
 */
export function candidateForVersion(
  version: string,
  canaryFiles: readonly string[],
): string | undefined {
  assertFinalVersion(version);
  const pattern = candidatePattern(version, "\\.json");
  let bestIndex: bigint | undefined;
  let bestTag: string | undefined;
  for (const name of canaryFiles) {
    const match = pattern.exec(name);
    if (match === null) continue;
    const rawIndex = match[1];
    if (rawIndex === undefined) continue;
    const index = BigInt(rawIndex);
    if (bestIndex === undefined || index > bestIndex) {
      bestIndex = index;
      bestTag = `v${version}-rc.${rawIndex}`;
    }
  }
  return bestTag;
}

/**
 * Highest published final release tag strictly lower than `version`, or
 * undefined when none exists. Fails closed on an unorderable published final
 * tag, matching `scripts/release-gate.ts`.
 */
export function previousFinalRelease(
  version: string,
  releases: readonly ListedRelease[],
): string | undefined {
  assertFinalVersion(version);
  let bestVersion: string | undefined;
  let bestTag: string | undefined;
  for (const release of releases) {
    if (release.draft || release.prerelease) continue;
    const published = versionOfTag(release.tag_name);
    if (published === undefined) {
      throw new Error("Published final release with an unorderable tag");
    }
    if (compareVersions(published, version) >= 0) continue;
    if (
      bestVersion === undefined ||
      compareVersions(published, bestVersion) > 0
    ) {
      bestVersion = published;
      bestTag = release.tag_name;
    }
  }
  return bestTag;
}

/**
 * Where the generated notes of a prerelease start: the highest published
 * release candidate below it. GitHub's own choice would be the previous
 * prerelease of any kind, so a candidate after a Ring 0 preview would list
 * only what came after that preview.
 */
export function previousCandidateRelease(
  version: string,
  releases: readonly ListedRelease[],
): string | undefined {
  return releases
    .filter(({ draft }) => !draft)
    .map(({ tag_name }) => versionOfTag(tag_name))
    .filter((entry) => entry !== undefined)
    .filter((entry) => /-rc\.\d+$/.test(entry))
    .filter((entry) => compareVersions(entry, version) < 0)
    .sort(compareVersions)
    .map(tagOf)
    .at(-1);
}

/**
 * Compute the `releases/generate-notes` parameters and provenance header for a
 * final release. Fails closed when the version, candidate tag, commit SHA or
 * canary file presence is invalid.
 */
export function finalReleaseNotesPlan(
  input: Readonly<{
    version: string;
    candidate: string;
    candidateCommit: string;
    releases: readonly ListedRelease[];
    canaryFiles: readonly string[];
  }>,
): FinalReleaseNotesPlan {
  assertFinalVersion(input.version);
  const exactCandidate = candidatePattern(input.version, "");
  if (!exactCandidate.test(input.candidate)) {
    throw new Error(
      `Candidate tag ${input.candidate} does not match v${input.version}-rc.<N>`,
    );
  }
  if (!COMMIT_SHA.test(input.candidateCommit)) {
    throw new Error(`Invalid candidate commit SHA: ${input.candidateCommit}`);
  }
  const canaryFile = `${input.candidate}.json`;
  if (!input.canaryFiles.includes(canaryFile)) {
    throw new Error(
      `Missing canary record qualification/canary/${canaryFile} for ${input.candidate}`,
    );
  }

  const previousFinal = previousFinalRelease(input.version, input.releases);
  let previousNotesTag: string | null = null;
  if (previousFinal !== undefined) {
    const previousVersion = versionOfTag(previousFinal);
    if (previousVersion === undefined) {
      throw new Error("Published final release with an unorderable tag");
    }
    const previousCandidate = candidateForVersion(
      previousVersion,
      input.canaryFiles,
    );
    const publishedTags = new Set(
      input.releases
        .filter((entry) => !entry.draft)
        .map((entry) => entry.tag_name),
    );
    previousNotesTag =
      previousCandidate !== undefined && publishedTags.has(previousCandidate)
        ? previousCandidate
        : previousFinal;
  }

  const origin = `Built from qualified candidate \`${input.candidate}\` (\`${input.candidateCommit}\`) with canary record \`qualification/canary/${canaryFile}\`.`;
  const header =
    previousFinal === undefined
      ? origin
      : previousNotesTag !== null && previousNotesTag !== previousFinal
        ? `${origin} Changes since \`${previousFinal}\` (\`${previousNotesTag}\`):`
        : `${origin} Changes since \`${previousFinal}\`:`;

  return Object.freeze({
    tag_name: input.candidate,
    previous_tag_name: previousNotesTag,
    previous_final: previousFinal ?? null,
    header,
  });
}

/** Combine the provenance header with a non-empty generated release notes body. */
export function formatFinalReleaseNotes(
  plan: Pick<FinalReleaseNotesPlan, "header">,
  generatedBody: string,
): string {
  const header = plan.header.trim();
  if (header === "") throw new Error("Release notes header is empty");
  const body = generatedBody.trim();
  if (body === "") throw new Error("Generated release notes body is empty");
  return `${header}\n\n${body}\n`;
}

/**
 * List regular `.json` filenames in `directory`, refusing a symlinked
 * directory or any symlinked `.json` entry.
 */
export async function readCanaryFiles(directory: string): Promise<string[]> {
  const dirStat = await lstat(directory);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Canary directory is not a real directory: ${directory}`);
  }
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (!entry.name.endsWith(".json")) continue;
    if (entry.isSymbolicLink()) {
      throw new Error(
        `Canary record must not be a symlink: ${join(directory, entry.name)}`,
      );
    }
    if (entry.isFile()) files.push(entry.name);
  }
  return files.sort();
}

function parseFlags(argv: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (key === undefined || !key.startsWith("--") || value === undefined) {
      throw new Error(`Invalid flag arguments near: ${key ?? "(end)"}`);
    }
    flags.set(key.slice(2), value);
  }
  return flags;
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  if (command === "plan") {
    const version = flags.get("version") ?? "";
    const candidate = flags.get("candidate") ?? "";
    const candidateCommit = flags.get("candidate-commit") ?? "";
    const canaryDir = flags.get("canary-dir") ?? "";
    if (canaryDir === "") throw new Error("Missing --canary-dir");
    const releases = parseReleaseList(await Bun.stdin.text());
    const canaryFiles = await readCanaryFiles(canaryDir);
    const plan = finalReleaseNotesPlan({
      version,
      candidate,
      candidateCommit,
      releases,
      canaryFiles,
    });
    process.stdout.write(`${JSON.stringify(plan)}\n`);
  } else if (command === "start") {
    const start = previousCandidateRelease(
      flags.get("version") ?? "",
      parseReleaseList(await Bun.stdin.text()),
    );
    if (start !== undefined) console.log(start);
  } else if (command === "format") {
    const planFile = flags.get("plan-file") ?? "";
    if (planFile === "") throw new Error("Missing --plan-file");
    const parsed = JSON.parse(
      await readFile(planFile, "utf8"),
    ) as Partial<FinalReleaseNotesPlan> | null;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.header !== "string"
    ) {
      throw new Error("Invalid release notes plan file");
    }
    const output = formatFinalReleaseNotes(
      { header: parsed.header },
      await Bun.stdin.text(),
    );
    process.stdout.write(output);
  } else {
    throw new Error(`Unknown command: ${command ?? "(missing)"}`);
  }
}
