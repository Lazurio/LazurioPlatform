import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { digest, play, randomSession, scenarios, seeds } from "./executor-mcp";

// Records what the pinned program itself does in every exchange, for
// `executor-mcp-bridge.test.ts`; run it with every new pin:
//
//   bun tests/fixtures/executor-mcp-record.ts \
//     ~/.local/share/executor-cli/<version>/lib/node_modules/executor-<target>/bin/executor
//
// With `--check` after the program it writes nothing and fails when the
// program does anything else than what is recorded: how CI knows that the
// arm64 program behaves as the recorded x64 one.
//
// It starts only that program's `mcp`, against a daemon of its own in a
// private home; the Environment's Executor is not touched.

const [program, check] = process.argv.slice(2);
if (program === undefined) throw new Error("which program?");
const file = join(import.meta.dir, "executor-mcp-recorded.jsonl");
const exchanges: Record<string, unknown> = {};
for (const [name, scenario] of Object.entries(scenarios)) {
  const { transcript } = await play([program, "mcp"], scenario);
  exchanges[name] = transcript;
  console.log(`${transcript.exit}\t${name}`);
}
const random: Record<string, string> = {};
for (const seed of seeds) {
  const { transcript } = await play(
    [program, "mcp"],
    randomSession(seed),
    true,
  );
  random[seed] = digest(transcript);
  console.log(`${transcript.exit}\trandom session ${seed}`);
}
const text = [
  ...Object.entries(exchanges),
  ...Object.entries(random).map(([seed, sum]) => [`random ${seed}`, sum]),
]
  .map((line) => `${JSON.stringify(line)}\n`)
  .join("");
if (check !== "--check") await writeFile(file, text);
else {
  const recorded = (await readFile(file, "utf8")).split("\n");
  const differs = text
    .split("\n")
    .filter((line, index) => line !== recorded[index]);
  for (const line of differs) console.error(`differs: ${line}`);
  process.exit(
    differs.length === 0 && text.split("\n").length === recorded.length ? 0 : 1,
  );
}
