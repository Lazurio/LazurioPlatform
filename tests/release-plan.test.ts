import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releasePlan } from "../scripts/release-plan";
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

test("every release tag is built for Linux on x64 and arm64, and for nothing else", () => {
  for (const [version, prerelease] of [
    ["1.4.0-preview.2", true],
    ["1.4.0-rc.2", true],
    ["1.4.0", false],
  ] as const)
    expect(releasePlan(`refs/tags/v${version}`)).toEqual({
      tag: `v${version}`,
      version,
      prerelease,
      matrix: {
        include: [
          { target: "linux-arm64", os: "ubuntu-24.04-arm" },
          { target: "linux-x64", os: "ubuntu-24.04" },
        ],
      },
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

test("the manifest names exactly the supported targets, and fails when one was not built", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lazurio-release-plan-"));
  try {
    const write = () =>
      run("release-manifest.ts", [
        "--version",
        "1.4.0",
        "--commit",
        "a".repeat(40),
        "--directory",
        directory,
      ]);
    const manifest = join(directory, "manifest.json");
    const [first, ...rest] = linux;
    await writeFile(join(directory, artifactFile(first)), first);
    expect((await write()).code).not.toBe(0);
    expect(await Bun.file(manifest).exists()).toBe(false);
    for (const target of rest)
      await writeFile(join(directory, artifactFile(target)), target);
    expect((await write()).code).toBe(0);
    expect(
      Object.keys(parseManifest(await readFile(manifest)).targets),
    ).toEqual([...linux]);
  } finally {
    await rm(directory, { recursive: true });
  }
});
