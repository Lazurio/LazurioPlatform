import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import manifest from "../upstream.json";

const root = resolve(import.meta.dir, "..");
const digest = async (path: string) =>
  createHash("sha256")
    .update(await readFile(resolve(root, path)))
    .digest("hex");

// A component of T3 changed here would be lost with its next release, and
// this repository's own code among them would be taken for T3's.
test("every file taken from T3 Code is byte for byte the one upstream.json names", async () => {
  const taken = Object.entries(manifest.files);
  expect(
    await Promise.all(taken.map(async ([path]) => [path, await digest(path)])),
  ).toEqual(taken);
  expect(await digest("LICENSE.t3code")).toBe(manifest.license);
  const paths = new Set([
    ...Object.keys(manifest.files),
    ...Object.keys(manifest.adapted),
  ]);
  for (const name of await readdir(resolve(root, "src/components/ui")))
    expect(paths).toContain(`src/components/ui/${name}`);
});
