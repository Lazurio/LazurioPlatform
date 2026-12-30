import { expect, test } from "bun:test";
import { resolve } from "node:path";

// In Chat nothing of the vault leads to the Launchpad's own page of it: what
// a person does with it is here or is a step (`/step/settings?at=vault/…`).
const old =
  /\b(?:vaultPath|vaultSettingsPath|requestHref|secretRequestPath)\b|["'`]\/(?:settings\/)?vault\b/;

test("nothing of the vault leads to the Launchpad's old page", async () => {
  const sources = new Map<string, string>();
  const screens = resolve(import.meta.dir, "..");
  for (const file of new Bun.Glob("**/*.{ts,tsx}").scanSync(screens))
    if (
      /^(?:vault\/|settings\/(?:step\/|VaultSection))/.test(file) &&
      !file.endsWith(".test.ts")
    )
      sources.set(file, await Bun.file(resolve(screens, file)).text());
  expect([...sources.keys()]).toContain("vault/VaultRows.tsx");
  expect([...sources.keys()]).toContain("vault/step/ConnectStep.tsx");
  expect([...sources.keys()]).toContain("settings/VaultSection.tsx");
  expect(
    [...sources].filter(([, text]) => old.test(text)).map(([file]) => file),
  ).toEqual([]);
});

test("the scan knows the old addresses", () => {
  for (const line of [
    'import { vaultPath } from "@lazurio/platform/launchpad/routes";',
    "href={requestHref(request)}",
    'href="/vault"',
    "`/vault/requests/x`",
    'href="/settings/vault"',
  ])
    expect(old.test(line)).toBe(true);
  expect(old.test('ask("/api/vault/connect")')).toBe(false);
});
