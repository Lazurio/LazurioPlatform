import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { identityDefines } from "../src/update/identity";

// A FIXTURE build may name `machineRoot`, the directory its compiled product
// reads the Machine handover from instead of `/`, so that the product of a test
// does not read the handover (and through it the Folder) of the host the test
// runs on (#306, #1201). A release never carries it. These tests say so along
// the whole way, from the scripts that build a product for people, through the
// defines they pass, to the reader that takes the root from them; none of them
// reads the machine that runs it.
const repository = join(import.meta.dir, "..");
const identity = {
  version: "1.0.0",
  commit: "0123456789abcdef0123456789abcdef01234567",
  target: "linux-x64",
};
const fixture = { baseUrl: "http://127.0.0.1:1", trustedRoot: "/fixture/root" };
const names = (defines: string[]) =>
  defines.filter((_, index) => defines[index - 1] === "--define");

test("the defines of a build name a fixture only when it is given one, and a root only when the fixture names it", () => {
  const release = identityDefines(identity);
  expect(release.join(" ")).not.toContain("LAZURIO_BUILD_FIXTURE");
  expect(release.join(" ")).not.toContain("machineRoot");
  expect(names(release)).toHaveLength(3);
  expect(identityDefines(identity, fixture).join(" ")).not.toContain(
    "machineRoot",
  );
  expect(
    identityDefines(identity, { ...fixture, machineRoot: "/empty" }).join(" "),
  ).toContain("machineRoot");
});

// The scripts that build the executable people install (a release, and a
// candidate on its way to be one) pass `identityDefines` the identity and
// nothing else. A call with a second argument, or a script that names the
// fixture define or a root, fails here, and a reviewer reads the change.
test("the scripts that build a product for people pass no fixture to it", async () => {
  for (const script of [
    "scripts/release-build.ts",
    "scripts/build-candidate.ts",
  ]) {
    const source = await readFile(join(repository, script), "utf8");
    expect(source).not.toContain("LAZURIO_BUILD_FIXTURE");
    expect(source).not.toContain("machineRoot");
    expect(source).not.toContain("trustedRoot");
    const calls = [...source.matchAll(/identityDefines\(/g)];
    expect(calls).toHaveLength(1);
    // The one argument is one object: balance the parentheses and the braces.
    let depth = 0;
    let top = 0;
    let end = -1;
    for (
      let at = (calls[0]?.index ?? 0) + "identityDefines".length;
      at < source.length;
      at++
    ) {
      const character = source[at];
      if (character === "(" || character === "{") depth++;
      if (character === ")" || character === "}") depth--;
      if (character === "," && depth === 1) top++;
      if (depth === 0) {
        end = at;
        break;
      }
    }
    expect(end).toBeGreaterThan(0);
    expect(top).toBe(0);
  }
});

// The reader of a build that carries no fixture takes `/`, exactly as before;
// one that carries a root takes that; an invalid root stops the build's start.
async function readRoot(defines: string[]) {
  const directory = await mkdtemp(join(tmpdir(), "lazurio-machine-root-"));
  try {
    const entry = join(directory, "entry.ts");
    await writeFile(
      entry,
      `import { productionMachineContextSource } from ${JSON.stringify(join(repository, "src/machine/context"))};
console.log(JSON.stringify(productionMachineContextSource.root));`,
    );
    const bundle = join(directory, "entry.js");
    const build = Bun.spawnSync(
      [
        process.execPath,
        "build",
        entry,
        "--target=bun",
        "--outfile",
        bundle,
        ...defines,
      ],
      { cwd: repository, stdout: "pipe", stderr: "pipe" },
    );
    expect(build.exitCode).toBe(0);
    const run = Bun.spawnSync([process.execPath, bundle], {
      env: {},
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      code: run.exitCode,
      stdout: run.stdout.toString().trim(),
      stderr: run.stderr.toString(),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("a build without the fixture define reads the handover under `/`, as before", async () => {
  expect(await readRoot(identityDefines(identity))).toMatchObject({
    code: 0,
    stdout: JSON.stringify("/"),
  });
  expect(await readRoot(identityDefines(identity, fixture))).toMatchObject({
    code: 0,
    stdout: JSON.stringify("/"),
  });
});

test("a fixture build reads it under the root it names, and an invalid root stops its start", async () => {
  expect(
    await readRoot(
      identityDefines(identity, {
        ...fixture,
        machineRoot: "/fixture/machine",
      }),
    ),
  ).toMatchObject({ code: 0, stdout: JSON.stringify("/fixture/machine") });
  const invalid = await readRoot(
    identityDefines(identity, { ...fixture, machineRoot: "machine" }),
  );
  expect(invalid.code).not.toBe(0);
  expect(invalid.stderr).toContain("Invalid embedded fixture");
});
