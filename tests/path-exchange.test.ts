import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exchangePaths } from "../src/platform/exchange";

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

test("two directories trade places in one step, and a refusal changes nothing", async () => {
  root = await mkdtemp(join(tmpdir(), "path-exchange-"));
  const [first, second] = [join(root, "příští profil"), join(root, "second")];
  for (const [path, file] of [
    [first, "one"],
    [second, "two"],
  ] as const) {
    await mkdir(path);
    await writeFile(join(path, file), "");
  }
  exchangePaths(first, second);
  expect(await readdir(first)).toEqual(["two"]);
  expect(await readdir(second)).toEqual(["one"]);
  // A path that is not there, one that is not absolute, one with a NUL.
  for (const [one, other] of [
    [first, join(root, "missing")],
    ["first", second],
    [first, `${second}\0`],
  ] as const)
    expect(() => exchangePaths(one, other)).toThrow();
  expect(await readdir(first)).toEqual(["two"]);
  expect(await readdir(root)).toHaveLength(2);
});
