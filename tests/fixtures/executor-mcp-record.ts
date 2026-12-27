import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { play, scenarios } from "./executor-mcp";

// Records what the pinned program itself does in every exchange, for
// `executor-mcp-bridge.test.ts`; run it with every new pin:
//
//   bun tests/fixtures/executor-mcp-record.ts \
//     ~/.local/share/executor-cli/<version>/lib/node_modules/executor-<target>/bin/executor
//
// It starts only that program's `mcp`, against a daemon of its own in a
// private home; the Environment's Executor is not touched.

const program = process.argv[2];
if (program === undefined) throw new Error("which program?");
const recorded: Record<string, unknown> = {};
for (const [name, scenario] of Object.entries(scenarios)) {
  const { transcript } = await play([program, "mcp"], scenario);
  recorded[name] = transcript;
  console.log(`${transcript.exit}\t${name}`);
}
await writeFile(
  join(import.meta.dir, "executor-mcp-recorded.json"),
  `${JSON.stringify(recorded, null, 2)}\n`,
);
