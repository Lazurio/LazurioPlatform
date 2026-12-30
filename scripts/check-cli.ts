import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { embeddedIdentity, identityDefines } from "../src/update/identity";
import { productCompileFlags } from "./compile-flags";

// Compile the CLI outside the checkout. The fixture looks for a Machine
// handover in an empty directory, never in the host's installation.
const root = await mkdtemp(join(tmpdir(), "lazurio-check-"));
try {
  const binary = join(root, "lazurio");
  const machineRoot = join(root, "machine");
  await mkdir(machineRoot);
  const defines = identityDefines(embeddedIdentity(), {
    machineRoot,
    baseUrl: "http://127.0.0.1:1",
    trustedRoot: join(root, "unused.json"),
  });
  await $`${process.execPath} build src/cli.ts ${productCompileFlags} ${defines} --outfile ${binary}`;
  await $`${process.execPath} run scripts/smoke-candidate.ts ${binary}`;
} finally {
  await rm(root, { recursive: true, force: true });
}
