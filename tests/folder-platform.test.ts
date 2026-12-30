import { expect, test } from "bun:test";
import { executionOs } from "../src/folder/platform";

test("Linux is the only execution OS", () => {
  expect(executionOs("linux")).toBe("linux");
  for (const other of ["darwin", "win32", "freebsd"] as const)
    expect(() => executionOs(other)).toThrow("Unsupported execution OS");
});
