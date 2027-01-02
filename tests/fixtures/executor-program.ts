import { chmod, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { downloadVerified } from "../../src/executor/install";
import { executorPin, executorTarget } from "../../src/executor/pin";

// The pinned Executor program of this machine, downloaded and verified as
// `lazurio executor setup` does it, for the comparisons that need the real
// one (`executor-mcp-record.ts`, `EXECUTOR_PROGRAM` of
// `executor-mcp-bridge.test.ts`). It installs nothing; its last line is the
// program's path:
//
//   bun tests/fixtures/executor-program.ts <empty directory>

const [out] = process.argv.slice(2);
const target = executorTarget(process.platform, process.arch);
if (out === undefined || target === undefined)
  throw new Error("an empty directory on Linux, please");
const directory = resolve(out);
await mkdir(directory, { recursive: true });
const tarball = join(directory, "program.tgz");
await downloadVerified(
  fetch,
  executorPin.platforms[target],
  tarball,
  512 * 1024 * 1024,
);
const tar = Bun.spawn(["tar", "-xzf", tarball, "-C", directory]);
if ((await tar.exited) !== 0) throw new Error("tar failed");
const program = join(directory, "package", "bin", "executor");
await chmod(program, 0o755);
console.log(program);
