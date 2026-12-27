// Takes over the files of T3 Code named in upstream.json from a release of it.
// The checkout is any local one that has the release's commit:
//
//   bun scripts/upstream.ts <checkout> <release> <commit>
//
// A file kept as T3 has it is replaced and its hash recorded. An adapted one
// is only reported when T3 changed it since: its change is carried over by
// hand. `upstream.test.ts` checks the hashes.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import manifest from "../upstream.json";

const [checkout, release, revision] = process.argv.slice(2);
if (!checkout || !release || !revision)
  throw new Error(
    "Usage: bun scripts/upstream.ts <checkout> <release> <commit>",
  );
const root = resolve(import.meta.dir, "..");

function git(...args: string[]): Uint8Array {
  const result = Bun.spawnSync(["git", "-C", checkout as string, ...args]);
  if (!result.success) throw new Error(`git ${args[0]}: ${result.stderr}`);
  return result.stdout;
}
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

const commit = new TextDecoder()
  .decode(git("rev-parse", `${revision}^{commit}`))
  .trim();
const files: Record<string, string> = {};
for (const path of Object.keys(manifest.files).sort()) {
  const bytes = git("show", `${commit}:apps/web/${path}`);
  await Bun.write(resolve(root, path), bytes);
  files[path] = digest(bytes);
}
const adapted: Record<string, { upstream: string; why: string }> = {};
for (const [path, { upstream, why }] of Object.entries(manifest.adapted)) {
  const now = digest(git("show", `${commit}:apps/web/${path}`));
  if (now !== upstream)
    console.log(
      `${path} changed: git diff ${manifest.commit} ${commit} -- apps/web/${path}`,
    );
  adapted[path] = { upstream: now, why };
}
const license = git("show", `${commit}:LICENSE`);
await Bun.write(resolve(root, "LICENSE.t3code"), license);
await Bun.write(
  resolve(root, "upstream.json"),
  `${JSON.stringify(
    {
      repository: manifest.repository,
      release,
      commit,
      license: digest(license),
      files,
      adapted,
    },
    null,
    2,
  )}\n`,
);
