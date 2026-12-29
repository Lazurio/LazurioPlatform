import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";

// Nobody with the new Chat has to go to the Launchpad's own pages for what
// Settings show; Recovery alone stays there on purpose, for when Chat does
// not run. An address reaches a source by these functions or as written.
const ways = [
  /\b(?:settingsPath|settingsHref)\(([^)]*)\)/g,
  /\b(vaultPath|vaultHref)\b/g,
  /["'`](\/(?:settings|o|apps|files|integrations|vault|marketplace)\b[^"'`]*)["'`]/g,
];
const recovery = 'EnvironmentSection.tsx: "recovery"';
/** Its steps follow in a change of their own. */
const waits = "DevicesSection.tsx: ";

test("nothing in Settings leads to an old page but Recovery", async () => {
  const found: string[] = [];
  for await (const file of new Glob("**/*.{ts,tsx}").scan(import.meta.dir)) {
    if (file.endsWith(".test.ts")) continue;
    const source = await Bun.file(join(import.meta.dir, file)).text();
    for (const way of ways)
      for (const [, to] of source.matchAll(way)) found.push(`${file}: ${to}`);
  }
  expect(found.filter((each) => !each.startsWith(waits))).toEqual([recovery]);
});
