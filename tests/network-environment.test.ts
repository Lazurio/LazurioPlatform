import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnvironmentOf } from "../src/content/git";
import { ghContentGitHub } from "../src/content/github";
import { processGitHubHost } from "../src/content/host";
import { bunInstaller } from "../src/modules/bun-runtime";
import { processModuleHost } from "../src/modules/module-operations";
import { findTool } from "../src/tools/catalog";
import { networkEnvironmentOf } from "../src/tools/network-environment";
import { provisionOrganizationTools } from "../src/tools/organization-tools";
import { toolsEnvironmentOf } from "../src/tools/overview";
import type { ToolRunner, ToolStatus } from "../src/tools/status";
import { toolsSignIn } from "../src/tools/status";

// Child processes reach the network the way the Lazurio process does (#479):
// on an Environment whose only way out is an HTTP(S) proxy named in the
// process environment, with its own certificate authority, git, gh, a
// module's preparation, an official installer and the fetch of a pinned Bun
// get the standard proxy and certificate variables, exactly as this process
// has them. Without them, nothing of a child's environment changes. The
// anonymous clone takes none of them (#478 left as it is). Synthetic values
// only; nothing reaches a network.

const posix = process.platform !== "win32";
const posixTest = test.skipIf(!posix);

const network = {
  http_proxy: "http://proxy.example.test:3128",
  https_proxy: "http://proxy.example.test:3128",
  all_proxy: "socks5://proxy.example.test:1080",
  no_proxy: "localhost,127.0.0.1,.example.test",
  HTTP_PROXY: "http://proxy.example.test:3128",
  HTTPS_PROXY: "http://proxy.example.test:3128",
  ALL_PROXY: "socks5://proxy.example.test:1080",
  NO_PROXY: "localhost,127.0.0.1,.example.test",
  SSL_CERT_FILE: "/etc/ssl/certs/fixture-proxy.pem",
  SSL_CERT_DIR: "/etc/ssl/certs",
  NODE_EXTRA_CA_CERTS: "/etc/ssl/certs/fixture-proxy.pem",
  GIT_SSL_CAINFO: "/etc/ssl/certs/fixture-proxy.pem",
  GIT_SSL_CAPATH: "/etc/ssl/certs",
  CURL_CA_BUNDLE: "/etc/ssl/certs/fixture-proxy.pem",
  REQUESTS_CA_BUNDLE: "/etc/ssl/certs/fixture-proxy.pem",
};

let root = "";
let home = "";
let bin = "";
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "network-environment-"));
  home = join(root, "home");
  bin = join(root, "bin");
  await mkdir(home, { recursive: true });
  await mkdir(bin, { recursive: true });
  // Only found on PATH, never run: the runner below stands in for them.
  for (const name of ["gh", "git"]) {
    await writeFile(join(bin, name), "#!/bin/sh\nexit 0\n");
    await chmod(join(bin, name), 0o755);
  }
});
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

/** The environment a process of `env` passes on, as Lazurio's own
 * process: PATH, HOME, an XDG directory, a credential and an unrelated
 * name, plus `extra`. */
const processEnvironment = (extra: Record<string, string> = {}) => ({
  PATH: bin,
  HOME: home,
  XDG_CONFIG_HOME: join(home, ".config"),
  GH_TOKEN: "fixture-token-not-passed",
  FTP_PROXY: "http://not-a-standard-name.example.test",
  LANG: "C.UTF-8",
  ...extra,
});

/** A runner that records each environment it is given and answers 0. */
function recording(stdout = "") {
  const seen: Record<string, string>[] = [];
  const run: ToolRunner = async (_command, _timeout, env) => {
    seen.push({ ...env });
    return { exitCode: 0, stdout, stderr: "" };
  };
  return { seen, run };
}

const networkOf = (env: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => Object.hasOwn(network, name)),
  );

test("the proxy and certificate variables are exactly the standard names that are set, in either case; nothing else and nothing composed", () => {
  expect(networkEnvironmentOf(processEnvironment(network))).toEqual(network);
  expect(networkEnvironmentOf(processEnvironment())).toEqual({});
  // Only what is set: one name alone is passed alone.
  expect(
    networkEnvironmentOf(processEnvironment({ HTTPS_PROXY: "http://p:1" })),
  ).toEqual({ HTTPS_PROXY: "http://p:1" });
  expect(networkEnvironmentOf({ https_proxy: undefined })).toEqual({});
  // A name that only looks like one is not passed.
  expect(
    networkEnvironmentOf({
      Https_Proxy: "http://p:1",
      HTTPS_PROXY_USER: "someone",
      SSL_CERT_FILES: "/x",
    }),
  ).toEqual({});
});

test("git gets the proxy and certificates beside SSH and its configuration; without them exactly what it got before", () => {
  const ssh = {
    SSH_AUTH_SOCK: "/run/user/1000/agent.sock",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "safe.directory",
    GIT_CONFIG_VALUE_0: "*",
  };
  expect(gitEnvironmentOf(processEnvironment({ ...ssh, ...network }))).toEqual({
    ...ssh,
    ...network,
    XDG_CONFIG_HOME: join(home, ".config"),
  });
  expect(gitEnvironmentOf(processEnvironment(ssh))).toEqual({
    ...ssh,
    XDG_CONFIG_HOME: join(home, ".config"),
  });
});

posixTest(
  "the operator's clone runs with the proxy and certificates, the anonymous clone with none of them (#478 unchanged)",
  async () => {
    const env = processEnvironment(network);
    const { seen, run } = recording();
    const { git } = processGitHubHost({
      env,
      platform: process.platform,
      tools: toolsEnvironmentOf(env, process.platform, run),
    });
    await git.clone({
      url: "git@github.com:fixture/root.git",
      directory: join(root, "operator-clone"),
      branch: "main",
    });
    expect(networkOf(seen.at(-1) ?? {})).toEqual(network);
    await git.clone({
      url: "https://github.com/fixture/root.git",
      directory: join(root, "anonymous-clone"),
      branch: "main",
      credentialHelper: "",
    });
    expect(networkOf(seen.at(-1) ?? {})).toEqual({});
  },
);

posixTest(
  "gh gets the proxy and certificates as this process has them, and without them exactly its earlier environment",
  async () => {
    for (const given of [network, {}]) {
      const env = processEnvironment(given);
      const { seen, run } = recording('{"login":"fixture"}');
      await ghContentGitHub(
        toolsEnvironmentOf(env, process.platform, run),
      ).viewer();
      expect(seen.length).toBeGreaterThan(0);
      for (const passed of seen)
        expect(passed).toEqual({
          ...given,
          GH_PROMPT_DISABLED: "1",
          GH_NO_UPDATE_NOTIFIER: "1",
          NO_COLOR: "1",
          HOME: home,
          PATH: bin,
          XDG_CONFIG_HOME: join(home, ".config"),
        });
    }
  },
);

test("a sign-in probe asks its provider through the proxy too, and gets nothing more without it", async () => {
  const codex = findTool("codex");
  if (codex?.signInProbe === undefined) throw new Error("codex probe");
  const status = {
    name: "codex",
    command: "codex",
    installed: true,
    path: join(bin, "codex"),
    updater: "self",
    source: "fixture",
  } as ToolStatus;
  for (const given of [network, {}]) {
    const env = processEnvironment(given);
    const { seen, run } = recording("Logged in using ChatGPT");
    await toolsSignIn(
      [{ probe: codex.signInProbe, status }],
      toolsEnvironmentOf(env, process.platform, run),
    );
    expect(seen).toEqual([
      {
        ...given,
        PATH: bin,
        HOME: home,
        XDG_CONFIG_HOME: join(home, ".config"),
      },
    ]);
  }
});

posixTest(
  "an Organization tool's official installer downloads through the proxy",
  async () => {
    const env = processEnvironment(network);
    const tools = toolsEnvironmentOf(env, process.platform);
    const installers: Record<string, string>[] = [];
    const run: ToolRunner = async (command, _timeout, passed) => {
      if (command[0] === "/bin/sh") installers.push({ ...passed });
      return { exitCode: 1, stdout: "", stderr: "" };
    };
    await provisionOrganizationTools({
      tools: [{ tool: "pnpm", minimum: "11.0.0" }],
      path: "/usr/bin:/bin",
      home: join(root, "tools-home"),
      network: tools.network,
      platform: process.platform,
      run,
    });
    expect(installers).toHaveLength(1);
    expect(networkOf(installers[0] ?? {})).toEqual(network);
  },
);

posixTest(
  "the fetch of a pinned Bun runs Bun's installer through the proxy, and without it with only its home, PATH and TMPDIR",
  async () => {
    const seen = join(root, "installer-environment.json");
    const installer = join(root, "fake-bun");
    // Records the environment it was started with, then fails as a registry
    // that does not answer: nothing is installed.
    await writeFile(installer, `#!/bin/sh\n/usr/bin/env > '${seen}'\nexit 1\n`);
    await chmod(installer, 0o755);
    for (const given of [network, undefined]) {
      const directory = await mkdtemp(join(root, "bun-fetch-"));
      await bunInstaller("http://127.0.0.1:9/")({
        installer,
        directory,
        packageName: "@oven/bun-linux-x64",
        version: "1.4.99",
        home: join(directory, "home"),
        cache: join(directory, "cache"),
        path: "/usr/bin:/bin",
        network: given,
        timeoutMs: 10_000,
      });
      const recorded = Object.fromEntries(
        (await readFile(seen, "utf8"))
          .trim()
          .split("\n")
          .map((line) => [
            line.slice(0, line.indexOf("=")),
            line.slice(line.indexOf("=") + 1),
          ]),
      );
      delete recorded.PWD;
      delete recorded.SHLVL;
      delete recorded._;
      expect(recorded).toEqual({
        ...(given ?? {}),
        HOME: join(directory, "home"),
        PATH: "/usr/bin:/bin",
      });
    }
  },
);

test("the module host of a process carries its proxy and certificates, and nothing without them", () => {
  expect(
    processModuleHost(processEnvironment(network), "linux").network,
  ).toEqual(network);
  expect(processModuleHost(processEnvironment(), "linux").network).toEqual({});
});
