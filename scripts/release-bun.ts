import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { compareVersions } from "../src/update/version";

/** Whether Lazurio may be released with its Bun (root decision 0267): every
 * Environment that updates runs its Apps on it. `.github/workflows/release.yml`
 * asks for each tag before anything is built, no pull request does:
 *
 *   bun run scripts/release-bun.ts
 *
 * A release is refused while a stable Bun above the one `package.json` pins has
 * been out for more than a week, or a published advisory rated high or
 * critical affects it, unless `qualification/bun.json` says for exactly this
 * version who may go on and why. What cannot be read or judged refuses too.
 * After Machines' `scripts/upstream-advisories.ts`, without what only its
 * other components need. */
export const recordFile = "qualification/bun.json";
const graceDays = 7;
const version = /^\d+\.\d+\.\d+$/;

export type BunRelease = Readonly<{ version: string; publishedAt: string }>;
export type Advisory = Readonly<{
  id: string;
  severity: string | null;
  summary: string;
  /** Its entries for the package `bun`. */
  affected: readonly Readonly<{
    range: string | null;
    patched: string | null;
  }>[];
}>;
/** Keyed by the advisory's GHSA id or the newer Bun's version. */
export type Assessments = Readonly<
  Record<
    string,
    { bun?: unknown; reviewed_at?: unknown; reason?: unknown } | undefined
  >
>;

/** Whether `bun` lies in a range such as ">= 1.0.21, < 1.4.4"; null when it
 * is written another way. */
function inRange(bun: string, range: string | null): boolean | null {
  const parts = (range ?? "").split(",").map((part) => part.trim());
  let inside = true;
  for (const part of parts) {
    const match = /^(>=|<=|>|<|=)\s*(\d+\.\d+\.\d+)$/.exec(part);
    if (match === null) return null;
    const order = compareVersions(bun, match[2] as string);
    inside &&= {
      ">=": order >= 0,
      "<=": order <= 0,
      ">": order > 0,
      "<": order < 0,
      "=": order === 0,
    }[match[1] as ">="];
  }
  return inside;
}

/** An advisory that names no version of Bun it can be compared with counts as
 * affecting this one. */
function affects(advisory: Advisory, bun: string): boolean {
  if (advisory.affected.length === 0) return true;
  return advisory.affected.some(({ range, patched }) => {
    if (patched !== null && version.test(patched))
      if (compareVersions(bun, patched) >= 0) return false;
    return inRange(bun, range) ?? true;
  });
}

/** Why `bun` may not be released now; empty when it may. */
export function bunProblems(input: {
  bun: string;
  releases: readonly BunRelease[];
  advisories: readonly Advisory[];
  assessed: Assessments;
  now: Date;
}): string[] {
  const { bun, assessed } = input;
  const open = (id: string) => {
    const found = assessed[id];
    return !(
      found?.bun === bun &&
      typeof found.reviewed_at === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(found.reviewed_at) &&
      typeof found.reason === "string" &&
      found.reason.trim() !== ""
    );
  };
  const overdue = input.releases
    .filter(
      (release) =>
        compareVersions(release.version, bun) > 0 &&
        !(
          input.now.getTime() - Date.parse(release.publishedAt) <=
          graceDays * 86_400_000
        ),
    )
    .sort((a, b) => compareVersions(b.version, a.version))[0];
  return [
    ...(overdue !== undefined && open(overdue.version)
      ? [
          `Bun ${overdue.version} has been out since ${overdue.publishedAt.slice(0, 10)}, more than ${graceDays} days (assess it as "${overdue.version}").`,
        ]
      : []),
    ...input.advisories
      .filter(
        (advisory) =>
          !["low", "medium"].includes(advisory.severity ?? "") &&
          affects(advisory, bun) &&
          open(advisory.id),
      )
      .map(
        (advisory) =>
          `${advisory.id} (${advisory.severity ?? "no rating"}) affects Bun ${bun}: ${advisory.summary}`,
      ),
  ];
}

if (import.meta.main) {
  const read = (path: string) =>
    JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
  const list = <T>(path: string, jq: string) =>
    execFileSync(
      "gh",
      ["api", "--paginate", `repos/oven-sh/bun/${path}`, "--jq", jq],
      {
        encoding: "utf8",
        maxBuffer: 64 * 1024 ** 2,
        stdio: ["ignore", "pipe", "inherit"],
      },
    )
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as T);
  const bun = String(read("package.json").packageManager).replace("bun@", "");
  const releases = list<BunRelease>(
    "releases?per_page=100",
    '.[] | select((.draft or .prerelease) | not) | {version: (.tag_name | ltrimstr("bun-v")), publishedAt: .published_at}',
  ).filter((release) => version.test(release.version));
  // An answer without any release is no answer.
  if (!releases.some((release) => release.version === bun))
    throw new Error(`Bun ${bun} is not among the releases of oven-sh/bun`);
  const problems = bunProblems({
    bun,
    releases,
    advisories: list<Advisory>(
      "security-advisories?state=published&per_page=100",
      '.[] | select(.withdrawn_at == null) | {id: .ghsa_id, severity, summary, affected: [.vulnerabilities[]? | select(.package.name == "bun") | {range: .vulnerable_version_range, patched: .patched_versions}]}',
    ),
    assessed: read(recordFile).assessed,
    now: new Date(),
  });
  for (const problem of problems) console.error(`::error::${problem}`);
  if (problems.length > 0) {
    console.error(
      `Raise Bun in package.json, or say in ${recordFile} why Lazurio may be released with ${bun} (docs/release-cycle.md).`,
    );
    process.exit(1);
  }
  console.log(`Lazurio may be released with Bun ${bun}.`);
}
