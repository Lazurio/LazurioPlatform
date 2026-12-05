import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  stat,
  writeFile,
} from "node:fs/promises";
import { join, relative } from "node:path";
import { resolveInstallBase } from "../../src/update/base";
import { nativeTarget, versionOfTag } from "../../src/update/identity";
import { layout, readHighWater, readSelector } from "../../src/update/layout";
import {
  artifactFile,
  bundleFile,
  manifestFile,
  parseManifest,
  sha256Hex,
} from "../../src/update/manifest";

/** The jump of a hosted Environment from an old final release straight to a
 * newer one, the way Machines moves it when a lane's pin rises
 * (Machines workloads/workspace-vm/ansible/roles/workspace_platform): the
 * staged newer executable runs `install --base <base> --json` over the old
 * installation (the offline update, docs/update.md "Offline update"), then
 * `machine folder-init`, `machine folder-refresh` and `machine inspect`
 * through the selector. The old installation is the one such an Environment
 * has: installed by the old release with its supervised Launchpad, and its
 * Folder adopted by that release from a handover in /etc/lazurio.
 *
 *   LAZURIO_QUALIFY_DISPOSABLE=1 bun run scripts/qualify/jump.ts <from tag> <to tag>
 *
 * Like journeys.ts it runs only on a disposable runner with an isolated HOME
 * (`.github/workflows/jump.yml` prepares it, the handover included) and uses
 * the real systemd user manager. It prints one line `JUMP-RESULT <json>` with
 * what passed and what the jump changed in the Folder and the update state. */

const repository = "Lazurio/LazurioPlatform";
const unit = "lazurio-launchpad.service";
const handover = "/etc/lazurio/lazurio.machine.json";
const home = process.env.HOME ?? "";
const target = nativeTarget(process.platform, process.arch);
const base =
  resolveInstallBase({
    platform: process.platform,
    env: process.env,
    homedir: home,
  }) ?? "";
const selector = layout(base).selector;
const folder = join(home, "Lazurio");
process.umask(0o077);

const productEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => name !== "GH_TOKEN" && name !== "GITHUB_TOKEN",
  ),
);

type Result = { code: number; stdout: string; stderr: string };
const steps: { step: string; ok: boolean; detail?: unknown }[] = [];

async function exec(
  command: readonly string[],
  env: Record<string, string | undefined> = productEnv,
): Promise<Result> {
  console.log(`$ ${command.join(" ")}`);
  const child = Bun.spawn([...command], {
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: 300_000,
  });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const code = await child.exited;
  for (const line of `${stdout}\n${stderr}`.trim().split("\n").slice(-25))
    console.log(`  > ${line}`);
  return { code, stdout, stderr };
}

// biome-ignore lint/suspicious/noExplicitAny: product JSON
function lastJson(text: string): any {
  const lines = text.trim().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines.slice(i).join("\n"));
    } catch {}
  }
  return undefined;
}

function record(step: string, ok: boolean, detail?: unknown) {
  steps.push({ step, ok, ...(detail === undefined ? {} : { detail }) });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${step} ${JSON.stringify(detail ?? "")}`);
  if (!ok) throw new Error(`${step} failed`);
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function waitFor(seconds: number, condition: () => Promise<boolean>) {
  const deadline = performance.now() + seconds * 1000;
  while (!(await condition().catch(() => false))) {
    if (performance.now() > deadline) return false;
    await Bun.sleep(500);
  }
  return true;
}

const systemctl = async (...args: string[]) =>
  (await exec(["systemctl", "--user", ...args])).stdout.trim();

const launchpadOn = (version: string) => async () =>
  (await systemctl("is-active", unit)) === "active" &&
  (await readlink(
    `/proc/${await systemctl("show", unit, "-p", "MainPID", "--value")}/exe`,
  )) === join(base, "versions", version, "lazurio") &&
  (await exists(layout(base).healthSocket));

/** A release, downloaded and verified as a custody verifies a staged file. */
async function release(tag: string, scratch: string): Promise<string> {
  const directory = join(scratch, tag);
  await mkdir(directory);
  const file = artifactFile(target);
  const env = process.env as Record<string, string>;
  const got = await exec(
    ["gh", "release", "download", tag, "--repo", repository, "--dir", directory,
      "--pattern", manifestFile, "--pattern", file, "--pattern", bundleFile],
    env,
  );
  const manifest = parseManifest(await readFile(join(directory, manifestFile)));
  const executable = join(directory, file);
  const digest = sha256Hex(await readFile(executable));
  let attested = got.code === 0;
  for (const name of [manifestFile, file])
    attested &&=
      (
        await exec(
          ["gh", "attestation", "verify", join(directory, name), "--bundle",
            join(directory, bundleFile), "--repo", repository, "--signer-workflow",
            `${repository}/.github/workflows/release.yml`, "--source-ref",
            `refs/tags/${tag}`],
          env,
        )
      ).code === 0;
  record(`${tag}: downloaded, digest and attestation`,
    attested && manifest.version === versionOfTag(tag) &&
      digest === manifest.targets[target]?.sha256,
    { version: manifest.version, sha256: digest });
  await chmod(executable, 0o700);
  return executable;
}

/** Every file of the Folder's generated part and of the update state, by
 * digest: what the jump changed is the difference of two of these. */
async function snapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (root: string, dir: string) => {
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const path = join(dir, name);
      const rel = relative(root, path);
      if (/^(organizations|personalspace)(\/|$)/.test(rel)) continue;
      const info = await stat(path).catch(() => undefined);
      if (!info) continue;
      if (info.isDirectory()) await walk(root, path);
      else if (info.isFile())
        out[`${root === folder ? "Folder" : "update"}/${rel}`] = sha256Hex(
          await readFile(path),
        ).slice(0, 12);
    }
  };
  await walk(folder, folder);
  await walk(layout(base).update, layout(base).update);
  return out;
}

async function revision(): Promise<string | undefined> {
  const text = await readFile(join(folder, "AGENTS.md"), "utf8").catch(() => "");
  return /base-instructions-\d+/.exec(text)?.[0];
}

/** `machine folder-init` as Machines runs it (no `--preset`, the handover
 * decides); where that release needs the preset named, as J7 names it. */
async function adopt(executable: string): Promise<{ kind?: string; preset: string }> {
  for (const preset of [[], ["--preset", "hosted-organization-personal"]]) {
    const result = await exec([executable, "machine", "folder-init", ...preset]);
    const answer = lastJson(result.stdout);
    if (result.code === 0)
      return { kind: answer?.kind, preset: preset.length ? preset[1] : "derived" };
  }
  return { preset: "refused" };
}

/** The handover as Machines writes it, with the runner's operator: the
 * fixture of `ref` (the newer release's tree by default). An old release
 * that cannot read today's handover adopts from the one of its own tag, and
 * Machines writes today's before the newer release runs. */
async function writeHandover(ref?: string) {
  const env = process.env as Record<string, string>;
  const text = ref
    ? (
        await exec(
          ["gh", "api", "-H", "Accept: application/vnd.github.raw",
            `repos/${repository}/contents/tests/fixtures/machine-context.json?ref=${ref}`],
          env,
        )
      ).stdout
    : await readFile(join(import.meta.dir, "../../tests/fixtures/machine-context.json"), "utf8");
  const context = JSON.parse(text);
  context.operator = {
    os_user: (await exec(["id", "-un"], env)).stdout.trim(),
    home,
    lazurio_root: folder,
  };
  const staged = join(home, "handover.json");
  await writeFile(staged, `${JSON.stringify(context, null, 2)}\n`);
  const written = await exec(
    ["sudo", "install", "-D", "-m", "0644", "-o", "root", "-g", "root", staged, handover],
    env,
  );
  if (written.code !== 0) throw new Error("the handover could not be written");
}

async function main() {
  const [from, to] = process.argv.slice(2);
  if (process.env.LAZURIO_QUALIFY_DISPOSABLE !== "1" || !from || !to || !home)
    throw new Error("usage: LAZURIO_QUALIFY_DISPOSABLE=1 jump.ts <from tag> <to tag>");
  if (await exists(base)) throw new Error(`an installation exists at ${base}`);
  const fromVersion = versionOfTag(from) as string;
  const toVersion = versionOfTag(to) as string;
  const scratch = await mkdtemp(join(home, "jump-releases-"));
  const old = await release(from, scratch);
  const neu = await release(to, scratch);
  // What workspace_baseline leaves before the Platform adopts the Folder.
  await mkdir(join(folder, "organizations"), { recursive: true, mode: 0o755 });
  await chmod(folder, 0o755);

  await writeHandover();
  let adoptedOld = await adopt(old);
  let handoverOfOld = false;
  if (adoptedOld.preset === "refused") {
    await writeHandover(from);
    adoptedOld = await adopt(old);
    handoverOfOld = true;
  }
  record(`${from}: machine folder-init`, adoptedOld.preset !== "refused",
    { ...adoptedOld, handover: handoverOfOld ? `fixture of ${from}` : "today's" });
  const installed = await exec([old, "install", "--base", base, "--service",
    "systemd-user", "--folder", folder, "--json"]);
  record(`${from}: install with its supervised Launchpad`,
    installed.code === 0, lastJson(installed.stdout)?.kind);
  record(`${from}: Launchpad up`, await waitFor(90, launchpadOn(fromVersion)));
  const before = await snapshot();
  const revisionBefore = await revision();
  const oldRecover = lastJson((await exec([selector, "recover", "--json", "--folder", folder])).stdout);
  console.log(`old recover verdict: ${oldRecover?.verdict}`);

  if (handoverOfOld) await writeHandover();
  // The jump: Machines' own command, with no --service.
  const started = performance.now();
  const jumped = await exec([neu, "install", "--base", base, "--json"]);
  const answer = lastJson(jumped.stdout);
  record(`${to}: install --base over ${from}`,
    jumped.code === 0 && answer?.kind === "updated",
    { exit: jumped.code, kind: answer?.kind, from: answer?.from, to: answer?.to });
  record(`${to}: Launchpad up`, await waitFor(90, launchpadOn(toVersion)),
    { seconds: Math.round((performance.now() - started) / 1000) });
  record("selector and high-water",
    (await readSelector(base)) === toVersion && (await readHighWater(base)) === toVersion);
  const kept = (await readdir(layout(base).versions)).filter((n) => !n.startsWith("."));
  record("only the new version kept", kept.length === 1 && kept[0] === toVersion, kept);
  const status = lastJson((await exec([selector, "update", "status", "--json"])).stdout);
  record("update status", status?.active === toVersion &&
    status?.legacyRollbackState === false && status?.stateInvalid === null,
    { active: status?.active, legacy: status?.legacyRollbackState, invalid: status?.stateInvalid });
  const adoptedNew = await adopt(selector);
  record(`${to}: machine folder-init`, adoptedNew.preset !== "refused", adoptedNew);
  const refreshed = await exec([selector, "machine", "folder-refresh"]);
  record(`${to}: machine folder-refresh`, refreshed.code === 0, lastJson(refreshed.stdout)?.kind);
  const inspected = await exec([selector, "machine", "inspect"]);
  record(`${to}: machine inspect`, inspected.code === 0);
  const healthy = await waitFor(60, async () => {
    const r = lastJson((await exec([selector, "recover", "--json", "--folder", folder])).stdout);
    const ok = (id: string) =>
      // biome-ignore lint/suspicious/noExplicitAny: product JSON
      r?.checks?.find((c: any) => c.id === id)?.outcome === "ok";
    return r?.verdict === "healthy" && ok("launchpad-unit") && ok("launchpad-health");
  });
  record(`${to}: recover healthy`, healthy);

  const after = await snapshot();
  const changed = Object.keys(after).filter((k) => k in before && before[k] !== after[k]);
  const added = Object.keys(after).filter((k) => !(k in before));
  const removed = Object.keys(before).filter((k) => !(k in after));
  const result = {
    from: fromVersion, to: toVersion, ok: true,
    revision: { before: revisionBefore, after: await revision() },
    oldRecover: oldRecover?.verdict,
    handover: handoverOfOld ? `fixture of ${from}, then today's` : "today's",
    folder: { changed: changed.length, added, removed },
    steps,
  };
  console.log(`JUMP-RESULT ${JSON.stringify(result)}`);
  console.log(`changed files: ${changed.join(" ")}`);
}

main().catch(async (error) => {
  console.log(`JUMP-RESULT ${JSON.stringify({ ok: false, error: String(error), steps })}`);
  for (const command of [
    ["systemctl", "--user", "status", unit, "--no-pager"],
    ["journalctl", "--user", "-u", unit, "--no-pager", "-n", "60"],
  ])
    await exec(command, process.env as Record<string, string>);
  await writeFile(join(home, "jump-failed"), String(error)).catch(() => {});
  process.exit(1);
});
