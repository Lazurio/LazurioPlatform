// Writes the setup kit for the agent on a user's computer (LZD-0067): the two
// text files of its local project, rendered from src/folder/device-agent.ts,
// the same source as the section of manual/this-machine.md.
//   bun scripts/device-agent-kit.ts <output-directory> [cs|en]
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deviceAgentKit } from "../src/folder/device-agent";

const [out, locale = "cs"] = process.argv.slice(2);
if (out === undefined || (locale !== "cs" && locale !== "en")) {
  console.error(
    "Usage: bun scripts/device-agent-kit.ts <output-directory> [cs|en]",
  );
  process.exit(2);
}
await mkdir(out, { recursive: true });
for (const [name, text] of Object.entries(deviceAgentKit(locale))) {
  await writeFile(join(out, name), text, { flag: "wx" });
  console.log(join(out, name));
}
