import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { parseIdentity } from "../src/update/identity";

// Tests the supplied bytes, never rebuilds or activates an installed product.
// Fixture smoke only; not browser UI or update qualification.
const binary = process.argv[2];
assert.equal(process.argv.length, 3);
assert.ok(binary && isAbsolute(binary));
assert.equal(process.platform, "linux");
const before = createHash("sha256")
  .update(await readFile(binary))
  .digest("hex");
const root = await realpath(await mkdtemp(join(tmpdir(), "candidate-smoke-")));
const folder = join(root, "Lazurio");
const env = { HOME: root, PATH: join(root, "no-tools") };
let server: ReturnType<typeof Bun.spawn> | undefined;
let watchdog: ReturnType<typeof setTimeout> | undefined;
const cli = async (args: string[]) => {
  const child = Bun.spawn([binary, ...args], {
    cwd: root,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill("SIGKILL"), 15_000);
  try {
    const [code, output, error] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    assert.equal(code, 0, "Candidate operation failed");
    assert.equal(error, "");
    return JSON.parse(output);
  } finally {
    clearTimeout(timeout);
  }
};
try {
  // The executable states its own identity; beside a candidate build it must
  // be the same fact as identity.json (docs/update.md "Identity in the binary").
  const embedded = parseIdentity(await cli(["--version", "--json"]));
  const declared = await readFile(
    join(dirname(binary), "identity.json"),
    "utf8",
  ).catch(() => undefined);
  if (declared !== undefined) {
    const { identity } = JSON.parse(declared);
    assert.deepEqual(embedded, {
      version: identity.version,
      commit: identity.sourceCommit,
      target: identity.target,
    });
  }
  const choices = [
    "--access",
    "local",
    "--purpose",
    "human",
    "--detail",
    "technical",
  ];
  // A new Folder states the workspace preset it was initialized with
  // (docs/workspace-presets.md); a workstation Folder gets the local one.
  const initialized = await cli([
    "folder-init",
    "--folder",
    folder,
    ...choices,
    "--locale",
    "cs",
  ]);
  assert.equal(initialized.kind, "initialized");
  assert.equal(initialized.revision, 1);
  assert.equal(typeof initialized.preset?.name, "string");
  assert.deepEqual(
    await cli([
      "profile-update",
      "--folder",
      folder,
      ...choices,
      "--locale",
      "en",
      "--expected-revision",
      "1",
    ]),
    { kind: "updated", revision: 2 },
  );
  const child = Bun.spawn([binary, "launchpad", "--folder", folder], {
    cwd: root,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  server = child;
  watchdog = setTimeout(() => child.kill("SIGKILL"), 15_000);
  const reader = child.stdout.getReader();
  let line = "";
  while (!line.includes("\n")) {
    const chunk = await reader.read();
    assert.ok(!chunk.done, "Launchpad exited before readiness");
    line += new TextDecoder().decode(chunk.value);
    assert.ok(line.length < 16_384, "Unexpected readiness output");
  }
  const session = new URL(JSON.parse(line.split("\n")[0] as string).url);
  assert.equal(session.protocol, "http:");
  assert.equal(session.hostname, "127.0.0.1");
  const get = (path: string) => {
    const url = new URL(path, session.origin);
    assert.equal(url.origin, session.origin);
    return fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
  };
  const page = await get("/");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /^text\/html\b/);
  const scripts = new Set<string>();
  const styles = new Set<string>();
  const html = await new HTMLRewriter()
    .on("script[src]", {
      element: (tag) => {
        scripts.add(tag.getAttribute("src") ?? "");
      },
    })
    .on('link[rel="stylesheet"]', {
      element: (tag) => {
        styles.add(tag.getAttribute("href") ?? "");
      },
    })
    .transform(page)
    .text();
  assert.ok(html.includes("<html"));
  for (const [paths, mime] of [
    [scripts, /^(?:application|text)\/javascript\b/],
    [styles, /^text\/css\b/],
  ] as const) {
    assert.ok(paths.size > 0, "Missing script or stylesheet");
    for (const path of paths) {
      const file = await get(path);
      assert.equal(file.status, 200);
      assert.match(file.headers.get("content-type") ?? "", mime);
      assert.ok((await file.arrayBuffer()).byteLength > 0);
    }
  }
  assert.equal((await get("/.lazurio/fonts/not-a-real.woff2")).status, 404);
  const request = (authorized: boolean) =>
    fetch(new URL("/api/profile", session), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        Origin: session.origin,
        ...(authorized
          ? { Authorization: `Bearer ${session.hash.slice(1)}` }
          : {}),
      },
      body: "{}",
    });
  assert.equal((await request(false)).status, 403);
  const profile = await request(true);
  assert.equal(profile.status, 200);
  const state = await profile.json();
  assert.equal(state.revision, 2);
  assert.equal(state.profile.locale, "en");
  child.kill("SIGTERM");
  assert.equal(await child.exited, 0);
  assert.equal(
    createHash("sha256")
      .update(await readFile(binary))
      .digest("hex"),
    before,
  );
  console.log(
    `PASS · ${before} · CLI initialization and update, embedded HTML, JS and CSS, API denial and profile, graceful shutdown.`,
  );
} finally {
  if (watchdog) clearTimeout(watchdog);
  if (server && server.exitCode === null) {
    server.kill("SIGKILL");
    await server.exited;
  }
  await rm(root, { recursive: true, force: true });
}
