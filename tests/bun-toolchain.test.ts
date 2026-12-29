import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  observeBunVersion,
  parseBunVersion,
} from "../src/modules/bun-toolchain";

test("the version the selected Bun reports is read from an explicit program with an empty environment; one that does not run has none", async () => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), "bun-toolchain-")));
  try {
    const at = (executable: string) =>
      observeBunVersion({ executable, cwd, env: {} });
    expect(await at(process.execPath)).toBe(Bun.version);
    expect(await at(join(cwd, "missing"))).toBeNull();
    expect(await at("/bin/false")).toBeNull();
    await expect(at("bun")).rejects.toThrow();
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("only an exact version on its own line and a quiet stderr is one", () => {
  expect(parseBunVersion("1.5.0\n", "")).toBe("1.5.0");
  for (const [stdout, stderr] of [
    ["1.5\n", ""],
    ["1.5.0-canary.1\n", ""],
    ["1.5.0\nmore\n", ""],
    ["1.5.0\n", "warning"],
    ["", ""],
  ] as const)
    expect(parseBunVersion(stdout, stderr)).toBeNull();
});
