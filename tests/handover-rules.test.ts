import { expect, test } from "bun:test";
import { join } from "node:path";

// Every `lazurio` command loads src/machine/context.ts, and compiling the
// vendored handover schema was the largest part of its start. In a process of
// its own, because another test file may have compiled the schema before.
test("the handover rules are compiled on the first read, once, and refuse the handover when they cannot be", () => {
  const child = Bun.spawnSync(
    [
      process.execPath,
      join(import.meta.dir, "fixtures/handover-rules-child.ts"),
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  expect(JSON.parse(child.stdout.toString())).toEqual({
    onLoad: 0,
    whileBroken: "machine-context-invalid",
    valid: "accepted",
    again: "accepted",
    compiled: 1,
  });
});
