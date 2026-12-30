import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { productCompileFlags } from "../scripts/compile-flags";

// The entry's bytecode in an executable of the pinned Bun: the trailer that
// ends the embedded modules, the offsets before it, the module table, and in
// its first record (the entry) the place of the bytecode, sixth and seventh.
const trailer = Buffer.from("\n---- Bun! ----\n");
function entryBytecode(executable: Buffer) {
  const end = executable.lastIndexOf(trailer) - 32;
  const start = end - Number(executable.readBigUInt64LE(end));
  const record = start + executable.readUInt32LE(end + 8);
  return {
    at: start + executable.readUInt32LE(record + 24),
    length: executable.readUInt32LE(record + 28),
  };
}

// Only on Linux: a changed executable has no valid signature on macOS.
test.skipIf(process.platform !== "linux")(
  "a product whose bytecode the engine rejects runs from its source with the same answers",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "lazurio-bytecode-"));
    try {
      const shipped = join(directory, "shipped");
      const build = Bun.spawnSync(
        [
          process.execPath,
          "build",
          resolve("src/cli.ts"),
          ...productCompileFlags,
          "--outfile",
          shipped,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      expect(build.exitCode, build.stderr.toString()).toBe(0);
      const bytes = await readFile(shipped);
      const { at, length } = entryBytecode(bytes);
      // The whole product, not a stub: without bytecode this is 0.
      expect(length).toBeGreaterThan(1024 * 1024);
      // The engine compares the version its bytecode starts with to its own.
      bytes.writeUInt32LE((bytes.readUInt32LE(at) ^ 0xffffffff) >>> 0, at);
      const rejected = join(directory, "rejected");
      await writeFile(rejected, bytes, { mode: 0o755 });
      const run = (binary: string, args: string[]) => {
        const child = Bun.spawnSync([binary, ...args], {
          cwd: directory,
          env: { HOME: directory },
          stdout: "pipe",
          stderr: "pipe",
        });
        return [
          child.exitCode,
          child.stdout.toString(),
          child.stderr.toString(),
        ];
      };
      for (const [args, code] of [
        [["--version", "--json"], 0],
        [["--help"], 0],
        [["update", "status", "--json"], 0],
        [["organization", "list", "--folder", directory, "--json"], 0],
      ] as const) {
        const answer = run(shipped, [...args]);
        expect(answer[0], args.join(" ")).toBe(code);
        expect(run(rejected, [...args])).toEqual(answer);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  60_000,
);
