import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isPreviewVersion,
  releasePlan,
  releaseTargets,
} from "../scripts/release-plan";
import { updateTargets } from "../src/update/identity";
import { artifactFile, parseManifest } from "../src/update/manifest";
import { compareVersions } from "../src/update/version";

const root = join(import.meta.dir, "..");
const linux = ["linux-arm64", "linux-x64"] as const;

async function run(script: string, args: readonly string[]) {
  const child = Bun.spawn(
    [process.execPath, "run", join(root, "scripts", script), ...args],
    { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code: await child.exited, stdout, stderr };
}

test("a Ring 0 preview is built on Linux runners only", () => {
  expect(releasePlan("refs/tags/v1.4.0-preview.2")).toEqual({
    tag: "v1.4.0-preview.2",
    version: "1.4.0-preview.2",
    prerelease: true,
    matrix: {
      include: [
        { target: "linux-arm64", os: "ubuntu-24.04-arm" },
        { target: "linux-x64", os: "ubuntu-24.04" },
      ],
    },
  });
});

test("a candidate, a final release and everything that is not exactly a preview is built for every target", () => {
  for (const version of [
    "1.4.0",
    "1.4.0-rc.2",
    "1.4.0-preview",
    "1.4.0-preview.01",
    "1.4.0-preview.1.2",
    "1.4.0-rc.1.preview.1",
    "1.4.0-rc.1-preview.1",
  ]) {
    expect(isPreviewVersion(version)).toBe(false);
    expect(releaseTargets(version)).toEqual(updateTargets);
  }
  const { prerelease, matrix } = releasePlan("refs/tags/v1.4.0");
  expect(prerelease).toBe(false);
  expect(matrix.include).toContainEqual({
    target: "darwin-arm64",
    os: "macos-15",
  });
});

test("a preview orders below the candidates and the final release of its version, above the previous one", () => {
  const order = ["1.3.9", "1.4.0-preview.2", "1.4.0-preview.10", "1.4.0-rc.1"];
  expect([...order].reverse().sort(compareVersions)).toEqual(order);
});

test("the CLI prints the job's outputs and refuses a ref that is not a release tag", async () => {
  expect(
    await run("release-plan.ts", ["refs/tags/v1.4.0-preview.2"]),
  ).toMatchObject({
    code: 0,
    stdout: `tag=v1.4.0-preview.2
version=1.4.0-preview.2
prerelease=true
matrix={"include":[{"target":"linux-arm64","os":"ubuntu-24.04-arm"},{"target":"linux-x64","os":"ubuntu-24.04"}]}
`,
  });
  for (const ref of ["refs/heads/v1.4.0", "v1.4.0", "refs/tags/v1.4", ""])
    expect(await run("release-plan.ts", [ref])).toMatchObject({
      code: 1,
      stdout: "",
    });
});

test("the manifest names exactly the targets of its version, and fails when one was not built", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lazurio-release-plan-"));
  try {
    for (const target of linux)
      await writeFile(join(directory, artifactFile(target)), target);
    const write = (version: string) =>
      run("release-manifest.ts", [
        "--version",
        version,
        "--commit",
        "a".repeat(40),
        "--directory",
        directory,
      ]);
    const manifest = join(directory, "manifest.json");
    // Without the macOS executable there is no candidate and no final release.
    for (const version of ["1.4.0-rc.1", "1.4.0"]) {
      expect((await write(version)).code).not.toBe(0);
      expect(await Bun.file(manifest).exists()).toBe(false);
    }
    expect((await write("1.4.0-preview.1")).code).toBe(0);
    expect(
      Object.keys(parseManifest(await readFile(manifest)).targets),
    ).toEqual([...linux]);
  } finally {
    await rm(directory, { recursive: true });
  }
});

// A narrow static check of the final release's gate: it accepts a successful
// Qualify run, so the macOS check must be a job that can fail that run, at the
// candidate's tag.
test("the qualification of a candidate includes the whole macOS check at its tag", async () => {
  const workflow = Bun.YAML.parse(
    await readFile(join(root, ".github", "workflows", "qualify.yml"), "utf8"),
  ) as {
    jobs: Record<
      string,
      Readonly<{
        if?: string;
        "runs-on": string;
        "continue-on-error"?: unknown;
        strategy: { matrix: { shard: number[] } };
        steps: ReadonlyArray<
          Readonly<{
            run?: string;
            with?: Record<string, unknown>;
            "continue-on-error"?: unknown;
          }>
        >;
      }>
    >;
  };
  const job = workflow.jobs["macos-tests"];
  if (job === undefined) throw new Error("No macOS check");
  expect(job["runs-on"]).toBe("macos-15");
  expect(job.if).toBe("needs.resolve.outputs.tag != ''");
  expect(job.strategy.matrix.shard).toEqual([1, 2]);
  expect(job.steps[0]?.with?.ref).toBe(
    `refs/tags/\${{ needs.resolve.outputs.tag }}`,
  );
  const commands = job.steps.map((step) => step.run ?? "");
  expect(commands).toContain("bun run check:static");
  expect(
    commands.some((command) =>
      command.startsWith(`bun test --shard=\${{ matrix.shard }}/2 `),
    ),
  ).toBe(true);
  for (const part of [job, ...job.steps])
    expect(part["continue-on-error"]).toBeUndefined();
});
