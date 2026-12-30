import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { initializeFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { startLaunchpad } from "../src/launchpad/server";
import { composioBuild } from "../src/tools/composio-build";
import type { InstallFetch } from "../src/tools/install";
import { runTool } from "../src/tools/status";
import {
  fakeCodes,
  fakeLoginTools,
  realSshKeygen,
} from "./fixtures/fake-login-tools";

const keygen = realSshKeygen !== null;

type Json = Record<string, unknown>;

// A Folder, a private home with fake gh, composio and wacli, and a Launchpad
// on them. The process environment is never the source of a fact here.
async function session(
  tools: Parameters<typeof fakeLoginTools>[1] = ["gh", "composio", "wacli"],
  fetcher?: InstallFetch,
  architecture = () => "x64",
) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "launchpad-curated-")),
  );
  const home = join(parent, "home");
  const path = await fakeLoginTools(home, tools);
  const folder = join(parent, "Lazurio");
  await initializeFolder(folder, {
    os: executionOs(process.platform),
    access: "local",
    purpose: "human",
    locale: "en",
    detail: "concise",
  });
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    {},
    { path, home, xdg: {}, platform: process.platform, run: runTool },
    {
      ...(fetcher ? { fetch: fetcher } : {}),
      get arch() {
        return architecture();
      },
      login: { firstChallengeMs: 5_000, probeIntervalMs: 50, machine: "vm-01" },
    },
  );
  const url = new URL(app.url);
  const call = (route: string, body: unknown, override = {}) =>
    fetch(new URL(route, url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: url.origin,
        Authorization: `Bearer ${url.hash.slice(1)}`,
        ...override,
      },
      body: JSON.stringify(body),
    });
  const json = async (route: string, body: unknown) => {
    const response = await call(route, body);
    return {
      status: response.status,
      body: (await response.json()) as Json,
      response,
    };
  };
  return {
    parent,
    home,
    folder,
    app,
    call,
    json,
    approve: () => writeFile(join(home, "approve"), ""),
    async close() {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

async function until(
  read: () => Promise<Json>,
  done: (value: Json) => boolean,
  ms = 10_000,
): Promise<Json> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline)
      throw new Error(`Not reached: ${JSON.stringify(value)}`);
    await Bun.sleep(50);
  }
}

async function files(directory: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (current: string) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if ([".composio", ".wacli", "bin"].includes(entry.name)) continue;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) found.push(path);
    }
  };
  await walk(directory);
  return found;
}

const routes = [
  "/api/tools/install",
  "/api/tools/upgrade",
  "/api/tools/login/start",
  "/api/tools/login/poll",
  "/api/tools/login/cancel",
  "/api/tools/login/code",
  "/api/tools/logout",
  "/api/tools/composio/organizations",
  "/api/tools/composio/organization",
];

test("the curated routes share the admission of every route and refuse what they do not take", async () => {
  const opened = await session();
  try {
    for (const route of routes) {
      expect((await opened.call(route, {}, { Authorization: "" })).status).toBe(
        403,
      );
      expect(
        (await opened.call(route, {}, { Origin: "https://untrusted.example" }))
          .status,
      ).toBe(403);
      expect(
        (await opened.call(route, {}, { "Content-Type": "text/plain" })).status,
      ).toBe(415);
      expect(
        (
          await fetch(new URL(route, new URL(opened.app.url)), {
            headers: {
              Authorization: `Bearer ${new URL(opened.app.url).hash.slice(1)}`,
            },
          })
        ).status,
      ).toBe(405);
    }
    // No field beyond the named ones: not a path, not a command.
    for (const [route, body] of [
      ["/api/tools/install", { tool: "gh", path: "/usr/bin" }],
      ["/api/tools/upgrade", { tool: "composio", version: "0.4.4" }],
      ["/api/tools/login/start", { tool: "gh", command: ["sh"] }],
      ["/api/tools/login/code", { tool: "claude", session: "0".repeat(32) }],
      [
        "/api/tools/login/code",
        { tool: "claude", session: "0".repeat(32), code: "a#b", phone: "x" },
      ],
      ["/api/tools/logout", {}],
      ["/api/tools/composio/organizations", { tool: "composio" }],
    ] as const)
      expect((await opened.call(route, body)).status).toBe(400);
    expect((await opened.json("/api/tools/install", { tool: 3 })).status).toBe(
      400,
    );
    expect(
      await opened.json("/api/tools/install", { tool: "neon" }),
    ).toMatchObject({
      status: 409,
      body: { kind: "blocked", reason: "setup-agent", tool: "neon" },
    });
    expect(
      await opened.json("/api/tools/login/start", { tool: "git" }),
    ).toMatchObject({
      status: 409,
      body: { kind: "blocked", reason: "tool-unknown" },
    });
    // codex and claude sign in here too (F19's addendum of 2026-10-15);
    // this test's PATH has no codex.
    expect(
      await opened.json("/api/tools/login/start", { tool: "codex" }),
    ).toMatchObject({
      status: 200,
      body: { kind: "failed", tool: "codex", reason: "not-installed" },
    });
    expect(
      (
        await opened.json("/api/tools/login/start", {
          tool: "gh",
          phone: "+420123456789",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await opened.json("/api/tools/login/poll", {
          tool: "gh",
          session: "../x",
        })
      ).status,
    ).toBe(400);
    // "Link SSH key" is gh's only, and only as `true`.
    for (const body of [
      { tool: "gh", sshKey: false },
      { tool: "gh", sshKey: "yes" },
      { tool: "wacli", sshKey: true },
      { tool: "wacli", sshKey: true, phone: "+420123456789" },
    ])
      expect((await opened.json("/api/tools/login/start", body)).status).toBe(
        400,
      );
    expect(
      (await opened.json("/api/tools/composio/organization", { id: "a b" }))
        .status,
    ).toBe(400);
  } finally {
    await opened.close();
  }
});

test.skipIf(!keygen)(
  "gh: start returns the device code uncached to its holder only; poll reports signed in with the SSH key once",
  async () => {
    const opened = await session(["gh"]);
    try {
      const started = await opened.json("/api/tools/login/start", {
        tool: "gh",
      });
      expect(started.status).toBe(200);
      expect(started.response.headers.get("cache-control")).toBe("no-store");
      expect(started.body).toMatchObject({
        kind: "pending",
        tool: "gh",
        challenge: {
          kind: "device-code",
          url: "https://github.com/login/device",
          code: fakeCodes.gh,
        },
      });
      const handle = started.body.session as string;
      expect(handle).toMatch(/^[0-9a-f]{32}$/);
      expect(
        (
          await opened.json("/api/tools/login/poll", {
            tool: "gh",
            session: "0".repeat(32),
          })
        ).body,
      ).toEqual({ kind: "none", tool: "gh" });
      await opened.approve();
      const done = await until(
        async () =>
          (
            await opened.json("/api/tools/login/poll", {
              tool: "gh",
              session: handle,
            })
          ).body,
        (value) => value.kind !== "pending",
      );
      const key = join(opened.home, ".ssh", "id_ed25519");
      expect(done).toMatchObject({
        kind: "signed-in",
        tool: "gh",
        account: "octocat",
        ssh: {
          state: "linked",
          key: { path: key, created: true },
          registration: "added",
          knownHosts: "added",
        },
      });
      const fingerprint = ((done.ssh as Json).key as Json).fingerprint;
      // The card reads the new sign-in with the probe: SSH linked too.
      const status = (await opened.json("/api/tools/status", { signIn: true }))
        .body;
      expect((status.tools as Json[])[0]?.signIn).toEqual({
        state: "signed-in",
        account: "octocat",
        ssh: { state: "linked", fingerprint },
        identity: "person",
        // The sign-in from Settings → Tools asks for workflow (#823).
        workflow: true,
      });
      // "Link SSH key" of a signed-in gh: no code, the same key.
      const link = await opened.json("/api/tools/login/start", {
        tool: "gh",
        sshKey: true,
      });
      expect(link.status).toBe(200);
      const linked = await until(
        async () =>
          (
            await opened.json("/api/tools/login/poll", {
              tool: "gh",
              session: link.body.session ?? "0".repeat(32),
            })
          ).body,
        (value) => value.kind !== "pending",
      );
      expect(linked).toMatchObject({
        kind: "signed-in",
        ssh: {
          state: "linked",
          key: { created: false },
          registration: "already-registered",
        },
      });
      const logout = (await opened.json("/api/tools/logout", { tool: "gh" }))
        .body;
      expect(logout).toEqual({
        kind: "logged-out",
        tool: "gh",
        revocation: "local-only",
        sshKey: { state: "removed", fingerprint },
      });
      // No response carried the private key or the public key's blob.
      const privateKey = await readFile(key, "utf8");
      const blob = (await readFile(`${key}.pub`, "utf8")).split(
        " ",
      )[1] as string;
      for (const answer of [started.body, done, status, linked, logout]) {
        const text = JSON.stringify(answer);
        expect(text).not.toContain(blob);
        for (const line of privateKey.split("\n"))
          if (line.length > 20 && !line.startsWith("-----"))
            expect(text).not.toContain(line);
      }
      for (const file of [
        ...(await files(opened.home)),
        ...(await files(opened.folder)),
      ])
        expect(await readFile(file, "utf8")).not.toContain(fakeCodes.gh);
    } finally {
      await opened.close();
    }
  },
);

// "Připojit znovu" (#515) beside the Launchpad's reading of the tools, kept a
// minute (#535) and answered older at once while it reads anew (#551): the
// link drops it, so the page load right after reads the link working at once,
// and the link's own proof is the one every reading of this Launchpad uses
// after it (the page's, Refresh status, Integrace's); a sign-out drops it as
// well, so no page load answers the reading of before the sign-out, not even
// as stale. A page load reads as the page does (`allowStale`, #551).
test.skipIf(!keygen)(
  "gh connected badly, then linked, then signed out: each page load reads it as it is, never a reading from before, and the Launchpad's readings use the link's proof",
  async () => {
    const opened = await session(["gh"]);
    try {
      // Signed in as octocat from Settings → Tools (its scopes since #823),
      // without an SSH key here.
      await writeFile(join(opened.home, "gh.state"), "octocat\n");
      await writeFile(
        join(opened.home, "gh.scopes"),
        "gist read:org repo admin:public_key workflow\n",
      );
      const read = async (body: Json) => {
        const answer = (await opened.json("/api/tools/status", body)).body;
        return {
          stale: answer.stale,
          signIn: (answer.tools as Json[]).find((tool) => tool.name === "gh")
            ?.signIn as Json | undefined,
        };
      };
      const gh = async (body: Json) => (await read(body)).signIn;
      // A page load, as the page asks (#551).
      const load = () => read({ signIn: true, allowStale: true });
      const sshCalls = async () =>
        (await readFile(join(opened.home, "ssh.calls"), "utf8").catch(() => ""))
          .split("\n")
          .filter((line) => line.length > 0).length;
      // A page load: connected badly; the Launchpad keeps this reading.
      expect(await load()).toMatchObject({
        signIn: {
          state: "signed-in",
          account: "octocat",
          ssh: { state: "not-linked", reason: "no-key" },
        },
      });
      // "Připojit znovu": the SSH key's link of a signed-in gh.
      const link = await opened.json("/api/tools/login/start", {
        tool: "gh",
        sshKey: true,
      });
      expect(link.status).toBe(200);
      const linked = await until(
        async () =>
          (
            await opened.json("/api/tools/login/poll", {
              tool: "gh",
              session: link.body.session ?? "0".repeat(32),
            })
          ).body,
        (value) => value.kind !== "pending",
      );
      expect(linked).toMatchObject({
        kind: "signed-in",
        ssh: { state: "linked" },
      });
      const proved = await sshCalls();
      expect(proved).toBeGreaterThan(0);
      // The next page load, without `fresh`, is not the kept reading of
      // before the link, as current or as stale: it reads the link working.
      const afterLink = await load();
      expect(afterLink.stale).toBeUndefined();
      expect(afterLink.signIn?.ssh).toMatchObject({ state: "linked" });
      // Refresh status and Integrace's reading prove nothing again: the
      // link's proof is kept for every reading of this Launchpad.
      expect((await gh({ signIn: true, fresh: true }))?.ssh).toMatchObject({
        state: "linked",
      });
      const url = new URL(opened.app.url);
      const integrations = await fetch(
        new URL("/api/integrations?refresh=1", url),
        {
          headers: {
            Origin: url.origin,
            Authorization: `Bearer ${url.hash.slice(1)}`,
          },
        },
      );
      expect(integrations.status).toBe(200);
      expect(await sshCalls()).toBe(proved);
      // Signed out through this Launchpad: the next page load never answers
      // the linked reading of before it, not even as stale.
      const logout = await opened.json("/api/tools/logout", { tool: "gh" });
      expect(logout.body).toMatchObject({ kind: "logged-out", tool: "gh" });
      const afterLogout = await load();
      expect(afterLogout.stale).toBeUndefined();
      expect(afterLogout.signIn).toEqual({ state: "signed-out" });
    } finally {
      await opened.close();
    }
  },
  // Real processes (the fakes, ssh-keygen): slower under a loaded run.
  30_000,
);

// Pablo's review of #524: a status read already under way when gh signs out
// through this Launchpad read gh before the sign-out. Its answer is never
// given as current (nor taken for the shell's GitHub, first-run-shell's
// test of the probe): the route reads the tools again.
test("a status read under way across a sign-out through the Launchpad answers the facts after it, never the ones before", async () => {
  const opened = await session(["gh"]);
  try {
    await writeFile(join(opened.home, "gh.state"), "octocat\n");
    await writeFile(
      join(opened.home, "gh.scopes"),
      "gist read:org repo admin:public_key\n",
    );
    // gh's status answers signed in, and that answer is held back.
    await writeFile(join(opened.home, "hang.auth-status"), "");
    const reading = opened.json("/api/tools/status", {
      signIn: true,
      fresh: true,
    });
    const held = await until(
      async () => ({
        pid: (
          await readFile(join(opened.home, "hang.pid"), "utf8").catch(() => "")
        ).trim(),
      }),
      (value) => value.pid !== "",
    );
    await rm(join(opened.home, "hang.auth-status"));
    // Signed out through this Launchpad while the read waits for gh.
    const logout = await opened.json("/api/tools/logout", { tool: "gh" });
    expect(logout.body).toMatchObject({ kind: "logged-out", tool: "gh" });
    // gh delivers its answer from before the sign-out.
    process.kill(Number(held.pid));
    const answer = (await reading).body;
    expect(answer.stale).toBeUndefined();
    expect(
      (answer.tools as Json[]).find((tool) => tool.name === "gh")?.signIn,
    ).toEqual({ state: "signed-out" });
  } finally {
    await opened.close();
  }
}, 30_000); // Real processes (the fakes): slower under a loaded run.

test("wacli: the QR is drawn server-side as SVG and replaced when it rotates; cancel and shutdown kill the tool", async () => {
  const opened = await session(["wacli"]);
  try {
    const started = await opened.json("/api/tools/login/start", {
      tool: "wacli",
    });
    expect(started.body).toMatchObject({
      kind: "pending",
      challenge: { kind: "qr", payload: fakeCodes.qrFirst, sequence: 1 },
    });
    const first = started.body.qrSvg as string;
    expect(first).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/,
    );
    expect(first).not.toContain(fakeCodes.qrFirst);
    const handle = started.body.session as string;
    await writeFile(join(opened.home, "rotate"), "");
    const rotated = await until(
      async () =>
        (
          await opened.json("/api/tools/login/poll", {
            tool: "wacli",
            session: handle,
          })
        ).body,
      (value) => (value.challenge as Json | undefined)?.sequence === 2,
    );
    expect(rotated.qrSvg).not.toBe(first);
    // A lookalike path with a real session must not fall through to cancel.
    expect(
      await opened.json("/api/tools/login/unknown", {
        tool: "wacli",
        session: handle,
      }),
    ).toMatchObject({ status: 404, body: { error: "not-found" } });
    expect(
      (
        await opened.json("/api/tools/login/poll", {
          tool: "wacli",
          session: handle,
        })
      ).body.kind,
    ).toBe("pending");
    const helper = Number(
      await readFile(join(opened.home, "wacli.child"), "utf8"),
    );
    expect(
      (
        await opened.json("/api/tools/login/cancel", {
          tool: "wacli",
          session: handle,
        })
      ).body,
    ).toEqual({ kind: "cancelled", tool: "wacli" });
    const dead = async () => {
      const deadline = Date.now() + 5_000;
      for (;;) {
        try {
          process.kill(helper, 0);
        } catch {
          return;
        }
        if (Date.now() > deadline) throw new Error("The tool survived");
        await Bun.sleep(25);
      }
    };
    await dead();
    // A phone pairing, then the Launchpad shuts down while it runs.
    const phone = await opened.json("/api/tools/login/start", {
      tool: "wacli",
      phone: "+420 123 456 789",
    });
    expect(phone.body).toMatchObject({
      kind: "pending",
      challenge: {
        kind: "pair-code",
        phone: "+420123456789",
        code: fakeCodes.pair,
      },
    });
    expect(phone.body.qrSvg).toBeUndefined();
    const second = Number(
      await readFile(join(opened.home, "wacli.child"), "utf8"),
    );
    await opened.app.close();
    const deadline = Date.now() + 5_000;
    for (;;) {
      try {
        process.kill(second, 0);
      } catch {
        break;
      }
      if (Date.now() > deadline)
        throw new Error("The tool survived the shutdown");
      await Bun.sleep(25);
    }
  } finally {
    await rm(opened.parent, { recursive: true, force: true });
  }
});

test("composio: link, signed in, organizations with the current one, and the switch", async () => {
  const opened = await session(["composio"]);
  try {
    const started = await opened.json("/api/tools/login/start", {
      tool: "composio",
    });
    expect(started.body).toMatchObject({
      kind: "pending",
      challenge: {
        kind: "url",
        url: `https://dashboard.composio.dev/?cliKey=${fakeCodes.composioKey}`,
      },
    });
    await opened.approve();
    expect(
      await until(
        async () =>
          (
            await opened.json("/api/tools/login/poll", {
              tool: "composio",
              session: started.body.session,
            })
          ).body,
        (value) => value.kind !== "pending",
      ),
    ).toEqual({
      kind: "signed-in",
      tool: "composio",
      account: "op@example.com",
      organization: "First",
    });
    const reading = async () => {
      const { body } = await opened.json("/api/tools/status", { signIn: true });
      const calls = await readFile(join(opened.home, "composio.calls"), "utf8");
      return {
        signIn: (body.tools as Json[]).find((tool) => tool.name === "composio")
          ?.signIn,
        versions: calls.split("\n").filter((line) => line === "--version")
          .length,
      };
    };
    const first = await reading();
    expect(first.signIn).toMatchObject({ organization: "First" });
    expect(
      (await opened.json("/api/tools/composio/organizations", {})).body,
    ).toEqual({
      kind: "composio-organizations",
      organizations: [
        { id: "org_1", name: "First", current: true },
        { id: "org_2", name: "Second", current: false },
      ],
      // A computer: the person chooses the organization (decision F42,
      // addendum of 2026-10-13).
      organization: null,
      personal: false,
    });
    // Listing without a switch and declining a selection keep the reading.
    expect(
      (await opened.json("/api/tools/composio/organization", { id: "a b" }))
        .status,
    ).toBe(400);
    expect(await reading()).toEqual(first);
    // A sign-in operation drops it even when the session is not waiting.
    expect(
      await opened.json("/api/tools/login/code", {
        tool: "claude",
        session: "0".repeat(32),
        code: "a#b",
      }),
    ).toMatchObject({ status: 409, body: { error: "not-waiting" } });
    expect((await reading()).versions).toBe(first.versions + 1);
    expect(
      (await opened.json("/api/tools/composio/organization", { id: "org_2" }))
        .body,
    ).toEqual({
      kind: "composio-organization-selected",
      id: "org_2",
      organization: "Second",
    });
    expect((await reading()).signIn).toMatchObject({ organization: "Second" });
  } finally {
    await opened.close();
  }
});

test("install: a working tool is already installed; a missing one comes from the verified release", async () => {
  const body = '#!/bin/sh\n[ "$1" = "--version" ] && echo "wacli 0.19.0"\n';
  const header = new Uint8Array(512);
  const put = (value: string, at: number) =>
    header.set(new TextEncoder().encode(value), at);
  put("wacli", 0);
  put("0000755\0", 100);
  put(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
  put("0", 156);
  put("ustar\0", 257);
  const data = new Uint8Array(512);
  data.set(new TextEncoder().encode(body));
  const archive = new Uint8Array(
    gzipSync(Buffer.concat([header, data, new Uint8Array(1024)])),
  );
  const root = "https://github.com/openclaw/wacli/releases/download/v0.19.0";
  const asset = `wacli_0.19.0_linux_amd64.tar.gz`;
  const release: Record<string, BodyInit> = {
    "https://api.github.com/repos/openclaw/wacli/releases/latest":
      '{"tag_name":"v0.19.0"}',
    [`${root}/checksums.txt`]: `${createHash("sha256").update(archive).digest("hex")}  ${asset}\n`,
    [`${root}/${asset}`]: archive,
  };
  const fetcher: InstallFetch = async (url) =>
    release[url] === undefined
      ? new Response("", { status: 404 })
      : new Response(release[url]);
  const opened = await session(["gh"], fetcher);
  try {
    expect(
      (await opened.json("/api/tools/install", { tool: "gh" })).body,
    ).toMatchObject({
      kind: "already-installed",
      tool: "gh",
    });
    const installed = await opened.json("/api/tools/install", {
      tool: "wacli",
    });
    expect(installed.body).toMatchObject({
      kind: "installed",
      tool: "wacli",
      version: "0.19.0",
      path: join(opened.home, ".local", "bin", "wacli"),
      onPath: true,
    });
  } finally {
    await opened.close();
  }
});

const composioInstaller = `#!/bin/sh
set -eu
requested="\${COMPOSIO_INSTALL_VERSION:-}"
[ "\${COMPOSIO_GITHUB_OWNER:-}" = "Lazurio" ] || exit 3
printf '#!/bin/sh\\necho %s\\n' "\${requested#@composio/cli@}" > "$HOME/.local/bin/composio"
/bin/chmod 755 "$HOME/.local/bin/composio"
echo "Installing Composio CLI $requested"
`;

// "Update" of Settings → Tools (decision F42, addendum (3)): composio's update
// is its curated installer at Lazurio's build, the core of `lazurio tools
// update`; a tool without a pinned build has none.
test("upgrade: Update installs Lazurio's build of composio in place; a tool without a pinned build has none", async () => {
  const requests: string[] = [];
  const fetcher: InstallFetch = async (url) => {
    requests.push(url);
    return url === composioBuild.installer
      ? new Response(composioInstaller)
      : new Response("", { status: 404 });
  };
  const opened = await session(["gh", "composio"], fetcher);
  try {
    const composio = async (body: Json = {}) =>
      (
        (await opened.json("/api/tools/status", body)).body.tools as Json[]
      ).find((tool) => tool.name === "composio");
    // The fake composio is 0.3.1, not the build Lazurio pins.
    expect(await composio()).toMatchObject({
      installed: true,
      version: "0.3.1",
      pinned: "0.4.3-lazurio.3",
    });
    expect(
      await opened.json("/api/tools/upgrade", { tool: "gh" }),
    ).toMatchObject({
      status: 409,
      body: { kind: "blocked", reason: "update-unavailable", tool: "gh" },
    });
    expect(requests).toEqual([]);
    const updated = await opened.json("/api/tools/upgrade", {
      tool: "composio",
    });
    expect(updated).toMatchObject({
      status: 200,
      body: {
        kind: "tool-updated",
        tool: "composio",
        installer: {
          url: composioBuild.installer,
          version: "0.4.3-lazurio.3",
        },
        before: { version: "0.3.1" },
        after: { version: "0.4.3-lazurio.3" },
        changed: true,
      },
    });
    expect(requests).toEqual([composioBuild.installer]);
    expect(await composio()).toMatchObject({
      version: "0.4.3-lazurio.3",
      pinned: "0.4.3-lazurio.3",
    });
    // An Environment still on the previous pin, Lazurio's 0.4.3-lazurio.1:
    // not the build Lazurio pins now, and the same update brings it there.
    // Written behind the Launchpad's back, so read anew ("Refresh status")
    // rather than from its reading of the last minute.
    await writeFile(
      join(opened.home, ".local", "bin", "composio"),
      "#!/bin/sh\necho 0.4.3-lazurio.1\n",
      { mode: 0o755 },
    );
    expect(await composio({ fresh: true })).toMatchObject({
      version: "0.4.3-lazurio.1",
      pinned: "0.4.3-lazurio.3",
    });
    expect(
      await opened.json("/api/tools/upgrade", { tool: "composio" }),
    ).toMatchObject({
      status: 200,
      body: {
        kind: "tool-updated",
        before: { version: "0.4.3-lazurio.1" },
        after: { version: "0.4.3-lazurio.3" },
        changed: true,
      },
    });
    expect(await composio()).toMatchObject({ version: "0.4.3-lazurio.3" });
  } finally {
    await opened.close();
  }
});

for (const action of ["install", "upgrade"] as const) {
  const tools =
    action === "install" ? (["gh"] as const) : (["gh", "composio"] as const);
  const route = `/api/tools/${action}`;
  const success =
    action === "install"
      ? { kind: "installed", tool: "composio" }
      : { kind: "tool-updated", tool: "composio", changed: true };

  test(`${action}: only one installer per tool, and a reading made during the run expires when it ends`, async () => {
    const fetching = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let downloads = 0;
    const opened = await session(tools, async (url) => {
      if (url !== composioBuild.installer)
        return new Response("", { status: 404 });
      if (++downloads === 1) {
        fetching.resolve();
        await release.promise;
      }
      return new Response(composioInstaller);
    });
    // As a page loads: with the sign-ins, never fresh.
    const composio = async () =>
      (
        (await opened.json("/api/tools/status", { signIn: true })).body
          .tools as Json[]
      ).find((tool) => tool.name === "composio");
    const running = opened.json(route, { tool: "composio" });
    try {
      await Promise.race([fetching.promise, running]);
      expect(downloads).toBe(1);
      for (const other of ["/api/tools/install", "/api/tools/upgrade"])
        expect(await opened.json(other, { tool: "composio" })).toMatchObject({
          status: 409,
          body: { kind: "blocked", reason: "busy", tool: "composio" },
        });
      expect(
        await opened.json("/api/tools/install", { tool: "gh" }),
      ).toMatchObject({
        status: 200,
        body: { kind: "already-installed", tool: "gh" },
      });
      expect(downloads).toBe(1);
      expect(await composio()).toMatchObject(
        action === "install" ? { installed: false } : { version: "0.3.1" },
      );
      release.resolve();
      expect(await running).toMatchObject({
        status: 200,
        body: success,
      });
      expect(await composio()).toMatchObject({ version: "0.4.3-lazurio.3" });
      expect(
        await opened.json("/api/tools/install", { tool: "composio" }),
      ).toMatchObject({
        status: 200,
        body: { kind: "already-installed", tool: "composio" },
      });
    } finally {
      release.resolve();
      await opened.close();
    }
  });

  for (const failure of ["exception", "exit"] as const) {
    test(`${action}: retry after installer ${failure}`, async () => {
      // The installer turns a nonzero exit into an ordinary result. Throw
      // while selecting the build to exercise the HTTP exception path too.
      let first = true;
      const opened = await session(
        tools,
        async () => new Response(first ? "exit 1" : composioInstaller),
        () => {
          if (first && failure === "exception")
            throw new Error("Cannot select the installer");
          return "x64";
        },
      );
      try {
        const attempt = () => opened.json(route, { tool: "composio" });
        expect(await attempt()).toMatchObject(
          failure === "exception"
            ? {
                status: 400,
                body: {
                  error: "operation-failed",
                  recoveryMayBeRequired: true,
                },
              }
            : {
                status: 200,
                body: {
                  kind:
                    action === "install"
                      ? "install-failed"
                      : "tool-update-failed",
                  tool: "composio",
                },
              },
        );
        first = false;
        expect(await attempt()).toMatchObject({ status: 200, body: success });
      } finally {
        await opened.close();
      }
    });
  }
}
