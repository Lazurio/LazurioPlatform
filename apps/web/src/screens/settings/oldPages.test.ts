import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";

// Nobody with the new Chat has to go to the Launchpad's own pages for what
// Settings show. Recovery stays there on purpose, for when Chat does not run,
// and the row beside it leads to what Chat does not have. An address reaches
// a source by these functions or as written.
const ways = [
  /\b(?:settingsPath|settingsHref)\(([^)]*)\)/g,
  /\b(vaultPath|vaultHref|memoryPath)\b/g,
  /["'`](\/(?:settings|o|apps|files|integrations|vault|marketplace)\b[^"'`]*)["'`]/g,
];
const known = ['"recovery"', '"machine"', '"start"', "memoryPath"].map(
  (page) => `EnvironmentSection.tsx: ${page}`,
);

test("nothing in Settings leads to an old page but what Chat does not have", async () => {
  const found: string[] = [];
  for await (const file of new Glob("**/*.{ts,tsx}").scan(import.meta.dir)) {
    if (file.endsWith(".test.ts")) continue;
    const source = await Bun.file(join(import.meta.dir, file)).text();
    for (const way of ways)
      for (const [, to] of source.matchAll(way)) found.push(`${file}: ${to}`);
  }
  expect([...new Set(found)].sort()).toEqual([...known].sort());
});
