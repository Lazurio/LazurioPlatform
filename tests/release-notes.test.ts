import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ListedRelease } from "../scripts/release-gate";
import {
  candidateForVersion,
  finalReleaseNotesPlan,
  formatFinalReleaseNotes,
  previousCandidateRelease,
  previousFinalRelease,
  readCanaryFiles,
} from "../scripts/release-notes";

const root = join(import.meta.dir, "..");
const script = new URL("../scripts/release-notes.ts", import.meta.url).pathname;

const release = (
  tag_name: string,
  flags: Partial<Pick<ListedRelease, "draft" | "prerelease">> = {},
): ListedRelease => ({ tag_name, draft: false, prerelease: false, ...flags });

const jsonl = (entries: readonly unknown[]) =>
  entries.map((entry) => JSON.stringify(entry)).join("\n");

async function runCli(args: readonly string[], stdin: string) {
  const child = Bun.spawn([process.execPath, "run", script, ...args], {
    stdin: new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code: await child.exited, stdout, stderr };
}

test("candidateForVersion picks the highest numeric rc and ignores unrelated files", () => {
  expect(
    candidateForVersion("0.1.24", [
      "v0.1.24-rc.6.json",
      "v0.1.24-rc.10.json",
      "v0.1.24-rc.2.json",
      "v0.1.25-rc.99.json",
      "v0.1.24-rc.01.json",
      "README.md",
    ]),
  ).toBe("v0.1.24-rc.10");
  expect(candidateForVersion("0.1.7", ["v0.1.8-rc.70.json"])).toBeUndefined();
  expect(() => candidateForVersion("0.1.40-rc.1", [])).toThrow();
  expect(() => candidateForVersion("v0.1.40", [])).toThrow();
});

test("previousFinalRelease selects the highest published final strictly below version", () => {
  const releases = [
    release("v0.1.38"),
    release("v0.1.39-rc.2", { prerelease: true }),
    release("v0.1.39"),
    release("v0.1.40-rc.1", { prerelease: true }),
    release("v0.1.40", { draft: true }),
    release("v0.1.10"),
  ];
  expect(previousFinalRelease("0.1.40", releases)).toBe("v0.1.39");
  expect(previousFinalRelease("0.1.39", releases)).toBe("v0.1.38");
  expect(previousFinalRelease("0.1.10", releases)).toBeUndefined();
  expect(previousFinalRelease("0.1.0", [])).toBeUndefined();
  expect(() => previousFinalRelease("0.1.40", [release("nightly")])).toThrow();
});

test("finalReleaseNotesPlan diffs from previous final's published candidate to this candidate", () => {
  const releases = [
    release("v0.1.38-rc.2", { prerelease: true }),
    release("v0.1.38"),
    release("v0.1.39-rc.1", { prerelease: true }),
    release("v0.1.39-rc.2", { prerelease: true }),
  ];
  const canaryFiles = ["v0.1.38-rc.2.json", "v0.1.39-rc.2.json"];
  const plan = finalReleaseNotesPlan({
    version: "0.1.39",
    candidate: "v0.1.39-rc.2",
    candidateCommit: "d149801f12a8",
    releases,
    canaryFiles,
  });
  expect(plan).toEqual({
    tag_name: "v0.1.39-rc.2",
    previous_tag_name: "v0.1.38-rc.2",
    previous_final: "v0.1.38",
    header:
      "Built from qualified candidate `v0.1.39-rc.2` (`d149801f12a8`) with canary record `qualification/canary/v0.1.39-rc.2.json`. Changes since `v0.1.38` (`v0.1.38-rc.2`):",
  });
});

test("finalReleaseNotesPlan falls back cleanly when previous final had no published candidate or no prior final exists", () => {
  // Previous final has no canary record in qualification/canary/.
  expect(
    finalReleaseNotesPlan({
      version: "0.1.8",
      candidate: "v0.1.8-rc.70",
      candidateCommit: "abcdef123456",
      releases: [
        release("v0.1.7"),
        release("v0.1.8-rc.70", { prerelease: true }),
      ],
      canaryFiles: ["v0.1.8-rc.70.json"],
    }),
  ).toEqual({
    tag_name: "v0.1.8-rc.70",
    previous_tag_name: "v0.1.7",
    previous_final: "v0.1.7",
    header:
      "Built from qualified candidate `v0.1.8-rc.70` (`abcdef123456`) with canary record `qualification/canary/v0.1.8-rc.70.json`. Changes since `v0.1.7`:",
  });

  // Previous final has a canary file, but that candidate tag is only a draft or absent in releases.
  expect(
    finalReleaseNotesPlan({
      version: "0.1.39",
      candidate: "v0.1.39-rc.2",
      candidateCommit: "d149801f12a8",
      releases: [
        release("v0.1.38"),
        release("v0.1.38-rc.2", { draft: true, prerelease: true }),
      ],
      canaryFiles: ["v0.1.38-rc.2.json", "v0.1.39-rc.2.json"],
    }).previous_tag_name,
  ).toBe("v0.1.38");

  // First ever final release.
  expect(
    finalReleaseNotesPlan({
      version: "0.1.0",
      candidate: "v0.1.0-rc.1",
      candidateCommit: "1234567",
      releases: [release("v0.1.0-rc.1", { prerelease: true })],
      canaryFiles: ["v0.1.0-rc.1.json"],
    }),
  ).toEqual({
    tag_name: "v0.1.0-rc.1",
    previous_tag_name: null,
    previous_final: null,
    header:
      "Built from qualified candidate `v0.1.0-rc.1` (`1234567`) with canary record `qualification/canary/v0.1.0-rc.1.json`.",
  });
});

test("finalReleaseNotesPlan and formatFinalReleaseNotes fail closed on invalid inputs", () => {
  const valid = {
    version: "0.1.39",
    candidate: "v0.1.39-rc.2",
    candidateCommit: "d149801f12a8",
    releases: [release("v0.1.38")],
    canaryFiles: ["v0.1.39-rc.2.json"],
  };
  expect(() =>
    finalReleaseNotesPlan({ ...valid, version: "0.1.39-rc.2" }),
  ).toThrow();
  expect(() =>
    finalReleaseNotesPlan({ ...valid, candidate: "v0.1.38-rc.2" }),
  ).toThrow();
  expect(() =>
    finalReleaseNotesPlan({ ...valid, candidate: "v0.1.39" }),
  ).toThrow();
  expect(() =>
    finalReleaseNotesPlan({ ...valid, candidateCommit: "not-a-sha" }),
  ).toThrow();
  expect(() => finalReleaseNotesPlan({ ...valid, canaryFiles: [] })).toThrow();
  expect(() =>
    formatFinalReleaseNotes({ header: "" }, "## What's Changed"),
  ).toThrow();
  expect(() =>
    formatFinalReleaseNotes({ header: "Built from candidate." }, "   \n "),
  ).toThrow();
  expect(
    formatFinalReleaseNotes(
      { header: "Built from candidate." },
      "\n## What's Changed\n* Fix\n",
    ),
  ).toBe("Built from candidate.\n\n## What's Changed\n* Fix\n");
});

test("CLI plan and format run end-to-end and refuse symlinked canary records", async () => {
  const dir = await mkdtemp(join(tmpdir(), "release-notes-test-"));
  const canaryDir = join(dir, "canary");
  await Bun.write(join(canaryDir, "v0.1.38-rc.2.json"), "{}\n");
  await Bun.write(join(canaryDir, "v0.1.39-rc.2.json"), "{}\n");
  try {
    expect(await readCanaryFiles(canaryDir)).toEqual([
      "v0.1.38-rc.2.json",
      "v0.1.39-rc.2.json",
    ]);

    const planned = await runCli(
      [
        "plan",
        "--version",
        "0.1.39",
        "--candidate",
        "v0.1.39-rc.2",
        "--candidate-commit",
        "d149801f12a8",
        "--canary-dir",
        canaryDir,
      ],
      jsonl([
        release("v0.1.38-rc.2", { prerelease: true }),
        release("v0.1.38"),
        release("v0.1.39-rc.2", { prerelease: true }),
      ]),
    );
    expect(planned.code).toBe(0);
    const planPath = join(dir, "plan.json");
    await writeFile(planPath, planned.stdout, "utf8");
    expect(JSON.parse(planned.stdout)).toMatchObject({
      tag_name: "v0.1.39-rc.2",
      previous_tag_name: "v0.1.38-rc.2",
      previous_final: "v0.1.38",
    });

    const formatted = await runCli(
      ["format", "--plan-file", planPath],
      "## What's Changed\n* Fix (#1525)\n",
    );
    expect(formatted.code).toBe(0);
    expect(formatted.stdout).toBe(
      "Built from qualified candidate `v0.1.39-rc.2` (`d149801f12a8`) with canary record `qualification/canary/v0.1.39-rc.2.json`. Changes since `v0.1.38` (`v0.1.38-rc.2`):\n\n## What's Changed\n* Fix (#1525)\n",
    );

    // Empty generated body fails closed.
    const emptyBody = await runCli(["format", "--plan-file", planPath], "  \n");
    expect(emptyBody.code).not.toBe(0);

    // Symlinked canary record fails closed.
    const target = join(dir, "outside.json");
    await writeFile(target, "{}\n", "utf8");
    await symlink(target, join(canaryDir, "v0.1.40-rc.1.json"));
    const withSymlink = await runCli(
      [
        "plan",
        "--version",
        "0.1.39",
        "--candidate",
        "v0.1.39-rc.2",
        "--candidate-commit",
        "d149801f12a8",
        "--canary-dir",
        canaryDir,
      ],
      jsonl([release("v0.1.38")]),
    );
    expect(withSymlink.code).not.toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

type Workflow = {
  jobs: {
    qualified: {
      outputs?: Readonly<Record<string, string>>;
      env?: Readonly<Record<string, string>>;
      steps: ReadonlyArray<{ id?: string; run?: string }>;
    };
    publish: {
      needs: readonly string[];
      env?: Readonly<Record<string, string>>;
      steps: ReadonlyArray<{ name?: string; run?: string }>;
    };
  };
};

test("release.yml generates final release notes from the qualified candidate before touching drafts", async () => {
  const workflow = Bun.YAML.parse(
    await readFile(join(root, ".github", "workflows", "release.yml"), "utf8"),
  ) as Workflow;

  expect(workflow.jobs.qualified.outputs?.candidate).toBe(
    `\${{ steps.qualify.outputs.candidate }}`,
  );
  expect(workflow.jobs.qualified.outputs?.candidate_commit).toBe(
    `\${{ steps.qualify.outputs.candidate_commit }}`,
  );
  expect(workflow.jobs.qualified.env?.CANDIDATE).toBeUndefined();
  expect(workflow.jobs.qualified.env?.CANDIDATE_COMMIT).toBeUndefined();
  expect(workflow.jobs.publish.needs).toContain("qualified");
  expect(workflow.jobs.publish.env?.CANDIDATE).toBe(
    `\${{ needs.qualified.outputs.candidate }}`,
  );
  expect(workflow.jobs.publish.env?.CANDIDATE_COMMIT).toBe(
    `\${{ needs.qualified.outputs.candidate_commit }}`,
  );

  const draftStep = workflow.jobs.publish.steps.find(({ run }) =>
    run?.includes("gh release create"),
  );
  const run = draftStep?.run ?? "";
  expect(run).toContain("bun run scripts/release-notes.ts plan");
  expect(run).toContain("releases/generate-notes");
  expect(run).toContain("bun run scripts/release-notes.ts format");
  expect(run).toContain('--notes-file "$RUNNER_TEMP/notes.md"');
  // Final releases must not fall back to `--generate-notes` on the final tag;
  // only the prerelease branch uses `--generate-notes`.
  expect(run).not.toMatch(/flags=\([^)]*--generate-notes/);
  expect(run).toContain("flags+=(--prerelease --generate-notes)");
  expect(run).toContain('flags+=(--notes-start-tag "$start")');
  // Already-published refusal runs first; notes generation completes before any
  // existing draft release is deleted.
  expect(run.indexOf("is already published")).toBeLessThan(
    run.indexOf("scripts/release-notes.ts plan"),
  );
  expect(run.indexOf("scripts/release-notes.ts format")).toBeLessThan(
    run.indexOf("gh release delete"),
  );
});

test("a prerelease's notes start at the previous candidate, never at a Ring 0 preview", async () => {
  const releases = [
    release("v0.1.43-preview.2", { prerelease: true }),
    release("v0.1.43-preview.1", { prerelease: true }),
    release("v0.1.42"),
    release("v0.1.42-rc.10", { prerelease: true }),
    release("v0.1.42-rc.9", { prerelease: true }),
    release("v0.1.43-rc.1", { prerelease: true, draft: true }),
  ];
  for (const version of ["0.1.43-preview.3", "0.1.43-rc.1", "0.1.43-rc.2"])
    expect(previousCandidateRelease(version, releases)).toBe("v0.1.42-rc.10");
  expect(previousCandidateRelease("0.1.42-rc.10", releases)).toBe(
    "v0.1.42-rc.9",
  );
  expect(previousCandidateRelease("0.1.42-rc.1", releases)).toBeUndefined();
  expect(
    await runCli(["start", "--version", "0.1.43-rc.1"], jsonl(releases)),
  ).toMatchObject({ code: 0, stdout: "v0.1.42-rc.10\n" });
  expect(await runCli(["start", "--version", "0.1.43-rc.1"], "")).toMatchObject(
    { code: 0, stdout: "" },
  );
  expect(
    (await runCli(["start", "--version", "0.1.43-rc.1"], "not json")).code,
  ).not.toBe(0);
});

test("published Ring 0 previews change nothing in a final release's notes", () => {
  const plan = (releases: readonly ListedRelease[]) =>
    finalReleaseNotesPlan({
      version: "0.1.43",
      candidate: "v0.1.43-rc.1",
      candidateCommit: "a".repeat(12),
      releases,
      canaryFiles: ["v0.1.42-rc.3.json", "v0.1.43-rc.1.json"],
    });
  const releases = [
    release("v0.1.42"),
    release("v0.1.42-rc.3", { prerelease: true }),
    release("v0.1.43-rc.1", { prerelease: true }),
  ];
  expect(
    plan([
      release("v0.1.43-preview.1", { prerelease: true }),
      release("v0.1.44-preview.1", { prerelease: true }),
      ...releases,
    ]),
  ).toEqual(plan(releases));
});
