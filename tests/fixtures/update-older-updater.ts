// An older `lazurio update`, as a process of its own: under the update lock it
// waits for the restarted Launchpad, then, outside the lock, it writes the
// browser's unit as its own version knows it, and ends.
// argv: <command> <base> <file that says the Launchpad answers> <unit> <text>
import { readFile, writeFile } from "node:fs/promises";
import { withUpdateLock } from "../../src/update/activation";

const [, base, healthy, unit, text] = process.argv.slice(2) as string[];
await withUpdateLock(base as string, 0, async () => {
  console.log("locked");
  while ((await readFile(healthy as string).catch(() => null)) === null)
    await Bun.sleep(10);
});
await Bun.sleep(150);
await writeFile(unit as string, text as string);
