import { expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  assessReadiness,
  environmentDependencies,
  type Generation,
  type HostCondition,
  portabilityNotes,
  readReadinessInput,
  specVersion,
  type Verdict,
} from "../src/modules/readiness";
import { runModuleReadinessCommand } from "../src/modules/readiness-cli";
import { committedTree, sourceReader } from "../src/modules/readiness-git";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

type Files = Record<string, string>;

const manifest = (apps: string[]) =>
  JSON.stringify({
    schema_version: "lazurio.module.v1",
    id: "fixture",
    company: "Example",
    tcp_port_policy: { mode: apps.length === 0 ? "none" : "single" },
    port_leases:
      apps.length === 0 ? [] : [{ id: "main", host: "127.0.0.1", port: 4100 }],
    apps,
    ...(apps.length === 0 ? {} : { default_app: apps[0] }),
  });

const runtime = (extra: Record<string, unknown>, healthPath = "/health") => ({
  schema_version: "lazurio.runtime.v1",
  id: "fixture-web",
  title: "Fixture",
  company: "Example",
  module: "fixture",
  surface: "internal",
  dev_script: "dev",
  tags: [],
  listeners: [
    {
      id: "web",
      role: "entrypoint",
      lease: "main",
      protocol: "http",
      health: { kind: "http", path: healthPath },
    },
  ],
  ...extra,
});

const serverPackage = (
  dependencies: Record<string, string>,
  healthPath = "/health",
) =>
  JSON.stringify({
    name: "fixture",
    packageManager: "bun@1.3.4",
    scripts: { dev: "bun run dev", start: "bun run server.ts" },
    dependencies,
    lazurio: { runtime: runtime({ start_script: "start" }, healthPath) },
  });

/** A V3 server app that meets every static requirement. */
function readyServer(): Files {
  return {
    "lazurio.module.json": manifest(["app/v3/package.json"]),
    "app/v3/package.json": serverPackage({
      "@lazurio/module-kit": "github:Lazurio/module-kit#v0.4.0",
      "@lazurio/repository-db": "github:Lazurio/repository-db#v3.3.0",
    }),
    "app/v3/bun.lock": "{}",
    "app/v3/server.ts":
      "const access = appAccess(request);\nconst writer = process.env.LAZURIO_RUNTIME_DATA_WRITER;\n",
    "app/v3/tests/contract.test.ts":
      'import { mcpCall } from "@lazurio/module-kit/tools/testing";\n',
    ".github/workflows/ci.yml": "on: push\n",
  };
}

async function git(root: string, ...args: string[]) {
  const result = await runChild(["git", ...args], {
    cwd: root,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      GIT_CONFIG_NOSYSTEM: "1",
      HOME: root,
    },
  });
  if (result.exitCode !== 0)
    throw new Error(`git ${args[0]}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A Module checkout: `files` committed, `untracked` only on disk. With
 * `repository: false` it is a plain directory without Git. */
async function fixture<T>(
  files: Files,
  run: (root: string) => Promise<T>,
  options: {
    untracked?: Files;
    repository?: boolean;
    after?: (root: string) => Promise<void>;
  } = {},
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "module-ready-")));
  const write = async (all: Files) => {
    for (const [path, content] of Object.entries(all)) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
  };
  try {
    await write(files);
    if (options.repository !== false) {
      await git(root, "init", "-q");
      await git(root, "add", "-A");
      await git(root, "commit", "-q", "-m", "fixture");
    }
    await write(options.untracked ?? {});
    await options.after?.(root);
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const assess = (
  files: Files,
  options?: {
    untracked?: Files;
    repository?: boolean;
    after?: (root: string) => Promise<void>;
  },
  app?: string,
) =>
  fixture(
    files,
    async (root) => assessReadiness(await readReadinessInput(root, app)),
    options,
  );

const ids = (result: { findings: readonly { id: string }[] }) =>
  result.findings.map((item) => item.id).sort();

test("dependency specs name their version", () => {
  expect(specVersion("github:Lazurio/module-kit#v0.3.0")).toEqual([0, 3, 0]);
  expect(specVersion("^0.4.1")).toEqual([0, 4, 1]);
  expect(specVersion("0.2.0")).toEqual([0, 2, 0]);
  expect(specVersion("github:Lazurio/module-kit")).toBeNull();
});

test("a Module without an app is V0 and has no Application", async () => {
  const result = await assess({ "lazurio.module.json": manifest([]) });
  expect(result.generation).toBe("V0");
  expect(result.verdict).toBe("no-application");
  expect(result.findings).toEqual([]);
});

test("a V3 server that meets the static requirements is ready for live use, without a release tag", async () => {
  const result = await assess(readyServer());
  expect(result.generation).toBe("V3");
  expect(result.findings).toEqual([]);
  expect(result.verdict).toBe("ready-for-live");
});

test("a V3 server without the module kit, appAccess, the writer guard and deep health is not ready", async () => {
  const files = readyServer();
  files["app/v3/package.json"] = serverPackage(
    {
      "@lazurio/module-kit": "github:Lazurio/module-kit#v0.2.0",
      "@lazurio/repository-db": "github:Lazurio/repository-db#v3.3.0",
    },
    "/",
  );
  files["app/v3/server.ts"] = "export {};\n";
  delete files["app/v3/tests/contract.test.ts"];
  const result = await assess(files);
  expect(result.verdict).toBe("not-ready");
  expect(ids(result)).toEqual(
    [
      "app-access",
      "contract-tests",
      "health-shallow",
      "module-kit",
      "writer-guard",
    ].sort(),
  );
});

test("an app in app/v3 is V3 by its directory even without a direct repository-db dependency", async () => {
  const files = readyServer();
  files["app/v3/package.json"] = serverPackage({
    "@lazurio/module-kit": "github:Lazurio/module-kit#v0.4.0",
    "@example/data-wrapper": "1.0.0",
  });
  files["app/v3/server.ts"] = "const access = appAccess(request);\n";
  const result = await assess(files);
  expect(result.generation).toBe("V3");
  expect(ids(result)).toEqual(["writer-guard"]);
});

test("committed environment files anywhere are found, an ignored local one is not, and an untracked lockfile does not count", async () => {
  const files = readyServer();
  delete files["app/v3/bun.lock"];
  files[".env.staging"] = "A=1\n";
  files["tools/.env"] = "B=2\n";
  files[".env.example"] = "A=\n";
  files[".gitignore"] = "/.env\n";
  const result = await assess(files, {
    untracked: { ".env": "LOCAL=1\n", "app/v3/bun.lock": "{}" },
  });
  expect(ids(result)).toEqual(["env-file", "lockfile"]);
  const env = result.findings.find((item) => item.id === "env-file");
  expect(env?.message).toContain(".env.staging");
  expect(env?.message).toContain("tools/.env");
  expect(env?.message).not.toContain(".env.example");
  expect(env?.message).not.toContain(", .env)");
});

test("without Git the committed evidence is unknown, and an unchecked dependency on a person's Environment keeps the app from a trial too", async () => {
  const result = await assess(readyServer(), { repository: false });
  expect(ids(result)).toEqual(["git-unavailable", "source-incomplete"]);
  const unknown = result.findings.find(
    (item) => item.id === "source-incomplete",
  );
  expect(unknown?.level).toBe("blocker");
  expect(unknown?.message).toContain("a person's Environment");
  expect(result.verdict).toBe("not-ready");
});

test("an app outside the Module named by --app is refused and nothing of it is read", async () => {
  const outer = await realpath(await mkdtemp(join(tmpdir(), "outside-")));
  try {
    await mkdir(join(outer, "app"), { recursive: true });
    await writeFile(
      join(outer, "app/package.json"),
      serverPackage({ "@lazurio/module-kit": "0.4.0" }),
    );
    await writeFile(join(outer, "app/secret.ts"), "appAccess(\n");
    await fixture(readyServer(), async (root) => {
      const input = await readReadinessInput(
        root,
        `../${outer.split("/").pop()}/app/package.json`,
      );
      expect(input.app?.declarationError).toBe("app-not-declared");
      expect(input.app?.pkg).toBeNull();
      expect(input.app?.source).toBe("");
      const result = assessReadiness(input);
      expect(result.verdict).toBe("not-ready");
      expect(ids(result)).toEqual(["declaration-invalid"]);
    });
  } finally {
    await rm(outer, { recursive: true, force: true });
  }
});

test("an app with only a development script and no Bun pin is not ready", async () => {
  const result = await assess({
    "lazurio.module.json": manifest(["app/v1/package.json"]),
    "app/v1/package.json": JSON.stringify({
      name: "fixture",
      scripts: { dev: "vite" },
      lazurio: { runtime: runtime({}) },
    }),
  });
  expect(result.generation).toBe("V1");
  expect(ids(result)).toEqual(
    ["built-version-missing", "bun-pin", "ci-missing", "lockfile"].sort(),
  );
  expect(result.verdict).toBe("not-ready");
});

test("a static V2 app with siblings reports host conditions apart from its own verdict", async () => {
  const result = await assess({
    "lazurio.module.json": manifest(["app/v2/package.json"]),
    "app/v2/package.json": JSON.stringify({
      name: "fixture",
      packageManager: "bun@1.3.4",
      scripts: { dev: "astro dev", build: "astro build" },
      lazurio: {
        runtime: runtime({
          build_script: "build",
          build_output: "dist",
          required_module_slots: ["workspace/jobs/db", "workspace/stock"],
        }),
      },
    }),
    "app/v2/bun.lock": "{}",
    "data/v2/pages/index.md": "# Hello\n",
    ".github/workflows/ci.yml": "on: push\n",
  });
  expect(result.generation).toBe("V2");
  expect(result.verdict).toBe("ready-for-live");
  expect(result.hostConditions.map((item) => item.id)).toEqual([
    "static-app",
    "data-sibling",
    "api-sibling",
  ]);
});

test("an invalid manifest is not ready and names the reason", async () => {
  const result = await assess({ "lazurio.module.json": "{}" });
  expect(result.verdict).toBe("not-ready");
  expect(result.findings[0]?.id).toBe("manifest-invalid");
});

test("the command answers JSON and exits 1 only when not ready", async () => {
  await fixture(readyServer(), async (root) => {
    const ready = await runModuleReadinessCommand([
      "module",
      "readiness",
      root,
      "--json",
    ]);
    expect(ready.code).toBe(0);
    expect(JSON.parse(ready.text).verdict).toBe("ready-for-live");
  });
  await fixture({ "lazurio.module.json": "{}" }, async (root) => {
    const refused = await runModuleReadinessCommand([
      "module",
      "readiness",
      root,
    ]);
    expect(refused.code).toBe(1);
    expect(refused.text).toContain("not-ready");
  });
  await expect(
    runModuleReadinessCommand(["module", "readiness", "relative/path"]),
  ).rejects.toThrow("Usage");
});

test("another Bun than the Environment's is a warning that names what to set, and lowers nothing", async () => {
  const home = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-readiness-home-")),
  );
  const bun = async (version: string) => {
    const path = join(home, ".local/bin/bun");
    await Bun.write(path, `#!/bin/sh\necho ${version}\n`);
    await chmod(path, 0o755);
  };
  const check = (root: string, ...flags: string[]) =>
    runModuleReadinessCommand(["module", "readiness", root, ...flags], {
      HOME: home,
      PATH: "/usr/bin:/bin",
    });
  try {
    await fixture(readyServer(), async (root) => {
      // No Bun of an Environment (a CI runner): nothing to compare with.
      expect((await check(root)).result.warnings).toEqual([]);
      // The fixture pins 1.3.4.
      await bun("1.3.4");
      expect((await check(root)).result.warnings).toEqual([]);
      for (const version of ["1.5.0", "1.2.0"]) {
        await bun(version);
        const { code, text, result } = await check(root);
        expect(code).toBe(0);
        expect(result.verdict).toBe("ready-for-live");
        expect(result.warnings.map((item) => item.id)).toEqual(["bun-differs"]);
        expect(text).toContain("warn     bun-differs: ");
        expect(text).toContain(`Set packageManager to "bun@${version}"`);
      }
      expect(
        JSON.parse((await check(root, "--json")).text).warnings,
      ).toHaveLength(1);
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("source markers come from the committed tree, never through a symlinked directory", async () => {
  const outer = await realpath(await mkdtemp(join(tmpdir(), "outside-src-")));
  try {
    await writeFile(join(outer, "access.ts"), "appAccess(request);\n");
    const files = readyServer();
    files["app/v3/server.ts"] =
      "const writer = process.env.LAZURIO_RUNTIME_DATA_WRITER;\n";
    files["app/v3/sub/access.ts"] = "export {};\n";
    const result = await assess(files, {
      after: async (root) => {
        await rename(join(root, "app/v3/sub"), join(root, "app/v3/sub-old"));
        await symlink(outer, join(root, "app/v3/sub"));
      },
    });
    expect(ids(result)).toEqual(["app-access"]);
  } finally {
    await rm(outer, { recursive: true, force: true });
  }
});

test("committed evidence is HEAD's: a staged deletion hides no .env file, .envrc counts, a staged lockfile does not", async () => {
  const files = readyServer();
  files[".env.staging"] = "A=1\n";
  files[".envrc"] = "export B=2\n";
  delete files["app/v3/bun.lock"];
  const result = await assess(files, {
    untracked: { "app/v3/bun.lock": "{}" },
    after: async (root) => {
      await git(root, "rm", "-q", "--cached", ".env.staging");
      await git(root, "add", "app/v3/bun.lock");
    },
  });
  expect(ids(result)).toEqual(["env-file", "lockfile"]);
  const env = result.findings.find((item) => item.id === "env-file");
  expect(env?.message).toContain(".env.staging");
  expect(env?.message).toContain(".envrc");
});

test("an uncommitted CI workflow does not count", async () => {
  const files = readyServer();
  delete files[".github/workflows/ci.yml"];
  const result = await assess(files, {
    untracked: { ".github/workflows/ci.yml": "on: push\n" },
  });
  expect(ids(result)).toEqual(["ci-missing"]);
  expect(result.verdict).toBe("ready-for-trial");
});

test("a V3 app with only a static build has no server for its data", async () => {
  const result = await assess({
    "lazurio.module.json": manifest(["app/v3/package.json"]),
    "app/v3/package.json": JSON.stringify({
      name: "fixture",
      packageManager: "bun@1.3.4",
      scripts: { dev: "vite", build: "vite build" },
      dependencies: {
        "@lazurio/repository-db": "github:Lazurio/repository-db#v3.3.0",
      },
      lazurio: {
        runtime: runtime({ build_script: "build", build_output: "dist" }),
      },
    }),
    "app/v3/bun.lock": "{}",
    "app/v3/src/main.ts": "const writer = 'LAZURIO_RUNTIME_DATA_WRITER';\n",
    ".github/workflows/ci.yml": "on: push\n",
  });
  expect(result.generation).toBe("V3");
  expect(ids(result)).toEqual(["data-without-server"]);
  expect(result.verdict).toBe("not-ready");
});

test("a committed source file over the read limit makes its markers unknown, never absent", async () => {
  const files = readyServer();
  files["app/v3/server.ts"] =
    `const access = appAccess(request);\nconst writer = process.env.LAZURIO_RUNTIME_DATA_WRITER;\n// ${"x".repeat(1024 * 1024 + 10)}\n`;
  const result = await assess(files);
  expect(ids(result)).toEqual(["source-incomplete"]);
  expect(result.findings[0]?.message).toContain("app/v3/server.ts");
  expect(result.verdict).toBe("not-ready");
});

test("a marker found in the read source counts even when another file was skipped", async () => {
  const files = readyServer();
  files["app/v3/fixtures/generated.ts"] =
    `// ${"x".repeat(1024 * 1024 + 10)}\n`;
  const result = await assess(files);
  expect(result.findings).toEqual([]);
  expect(result.verdict).toBe("ready-for-live");
});

test("an unknown live-only marker is live evidence, not a blocker, and the message names only it", async () => {
  const files = readyServer();
  files["app/v3/tests/contract.test.ts"] =
    `import { mcpCall } from "@lazurio/module-kit/tools/testing";\n// ${"x".repeat(1024 * 1024 + 10)}\n`;
  const result = await assess(files);
  expect(ids(result)).toEqual(["source-incomplete"]);
  expect(result.findings[0]?.level).toBe("live");
  expect(result.findings[0]?.message).toContain("contract tests");
  expect(result.findings[0]?.message).not.toContain("appAccess");
  expect(result.verdict).toBe("ready-for-trial");
});

test("code that runs and was not read makes a dependency on a person's Environment unknown, never absent", async () => {
  const files = readyServer();
  files["app/v3/generated.ts"] = `// ${"x".repeat(1024 * 1024 + 10)}\n`;
  const result = await assess(files);
  expect(ids(result)).toEqual(["source-incomplete"]);
  expect(result.findings[0]?.level).toBe("blocker");
  expect(result.findings[0]?.message).toContain(
    "a dependency on a person's Environment",
  );
  expect(result.findings[0]?.message).toContain("app/v3/generated.ts");
  expect(result.verdict).toBe("not-ready");
});

test("every kind of a person's Environment is found in code that runs", () => {
  expect(environmentDependencies('spawnSync("gh", ["api", path])')).toEqual([
    "GitHub sign-in",
  ]);
  expect(
    environmentDependencies("await $`composio execute OUTLOOK_SEND_EMAIL`"),
  ).toEqual(["Integrations"]);
  expect(
    environmentDependencies('join(os.homedir(), "OneDrive", "Revize")'),
  ).toEqual(["files"]);
  expect(
    environmentDependencies(
      'fetch("https://launchpad.station.example.lazurio.io/x")',
    ),
  ).toEqual(["network"]);
  expect(
    environmentDependencies(
      "const writer = process.env.LAZURIO_RUNTIME_DATA_WRITER;",
    ),
  ).toEqual([]);
  // An Organization's own service address is no Environment's address.
  expect(
    environmentDependencies(
      'const vault = "https://vault.example.lazurio.io";',
    ),
  ).toEqual([]);
});

test("an app that relies on a person's Environment is not ready, and a test that does is no evidence", async () => {
  const files = readyServer();
  const inTestOnly = await assess({
    ...files,
    "app/v3/tests/github.test.ts": 'spawnSync("gh", ["auth", "status"]);\n',
  });
  expect(inTestOnly.verdict).toBe("ready-for-live");
  const relies = await assess({
    ...files,
    "app/v3/server.ts": `${files["app/v3/server.ts"]}spawnSync("gh", ["auth", "git-credential"]);\nconst root = join(os.homedir(), "inbox");\n`,
  });
  expect(relies.verdict).toBe("not-ready");
  const finding = relies.findings.find(
    (item) => item.id === "environment-dependency",
  );
  expect(finding?.level).toBe("blocker");
  expect(finding?.message).toContain("GitHub sign-in, files");
});

test("code that runs imports a file under scripts/ or migrations/: it runs too and its dependency counts", async () => {
  const files = readyServer();
  const result = await assess({
    ...files,
    "app/v3/server.ts": `import { whoami } from "./scripts/client";\n${files["app/v3/server.ts"]}`,
    "app/v3/scripts/client.ts":
      'import { token } from "../migrations/auth.js";\nexport const whoami = () => spawnSync("gh", ["api", "user"]);\n',
    "app/v3/migrations/auth.ts":
      "export const token = () => join(os.homedir(), '.config');\n",
    // Not imported by code that runs: still no evidence.
    "app/v3/scripts/release.ts": 'spawnSync("gh", ["release", "create"]);\n',
  });
  const finding = result.findings.find(
    (item) => item.id === "environment-dependency",
  );
  expect(finding?.message).toContain("GitHub sign-in, files");
  expect(result.verdict).toBe("not-ready");
  const alone = await assess({
    ...files,
    "app/v3/scripts/release.ts": 'spawnSync("gh", ["release", "create"]);\n',
  });
  expect(alone.verdict).toBe("ready-for-live");
});

test("code that runs imports a file elsewhere in the Module, outside the app directory: it is read and its dependency counts; an import that leaves the Module is unknown", async () => {
  const files = readyServer();
  const result = await assess({
    ...files,
    "app/v3/server.ts": `import { whoami } from "../../shared/client";\n${files["app/v3/server.ts"]}`,
    "shared/client.ts":
      'export const whoami = () => spawnSync("gh", ["api", "user"]);\n',
  });
  expect(
    result.findings.find((item) => item.id === "environment-dependency")
      ?.message,
  ).toContain("GitHub sign-in");
  expect(result.verdict).toBe("not-ready");
  const leaves = await assess({
    ...files,
    "app/v3/server.ts": `import { whoami } from "../../../elsewhere/client";\n${files["app/v3/server.ts"]}`,
  });
  const unknown = leaves.findings.find(
    (item) => item.id === "source-incomplete",
  );
  expect(unknown?.level).toBe("blocker");
  expect(unknown?.message).toContain("a dependency on a person's Environment");
  expect(unknown?.message).toContain("../../../elsewhere/client");
  expect(leaves.verdict).toBe("not-ready");
  // A stylesheet or an asset is no source and changes nothing.
  const styled = await assess({
    ...files,
    "app/v3/server.ts": `import "./styles.css";\n${files["app/v3/server.ts"]}`,
  });
  expect(styled.verdict).toBe("ready-for-live");
});

test("an import through a committed symlink is never followed: the dependency is unknown and blocks", async () => {
  const files = readyServer();
  files["app/v3/server.ts"] =
    `import { whoami } from "../../shared/link";\n${files["app/v3/server.ts"]}`;
  files["shared/client.ts"] =
    'export const whoami = () => spawnSync("gh", ["api", "user"]);\n';
  const result = await fixture(files, async (root) => {
    await symlink("client.ts", join(root, "shared/link.ts"));
    await git(root, "add", "-A");
    await git(root, "commit", "-q", "-m", "link");
    return assessReadiness(await readReadinessInput(root));
  });
  const unknown = result.findings.find(
    (item) => item.id === "source-incomplete",
  );
  expect(unknown?.level).toBe("blocker");
  expect(unknown?.message).toContain("../../shared/link");
  expect(result.verdict).toBe("not-ready");
});

test("imported files outside the app share the app's read budget: what is over it is unknown and blocks", async () => {
  const files = readyServer();
  const imports: string[] = [];
  for (let n = 0; n < 5; n++) {
    files[`shared/part${n}.ts`] =
      `export const part${n} = 1;\n// ${"x".repeat(900 * 1024)}\n`;
    imports.push(`import { part${n} } from "../../shared/part${n}";`);
  }
  files["app/v3/server.ts"] =
    `${imports.join("\n")}\n${files["app/v3/server.ts"]}`;
  const result = await assess(files);
  const unknown = result.findings.find(
    (item) => item.id === "source-incomplete",
  );
  expect(unknown?.level).toBe("blocker");
  expect(unknown?.message).toContain("shared/part");
  expect(result.verdict).toBe("not-ready");
});

test('application: "trial" keeps a V3 Module an Application and is refused for another generation', async () => {
  const files = readyServer();
  const declared = JSON.parse(files["lazurio.module.json"] as string);
  const v3 = await assess({
    ...files,
    "lazurio.module.json": JSON.stringify({
      ...declared,
      application: "trial",
    }),
  });
  expect(v3.generation).toBe("V3");
  expect(v3.verdict).toBe("ready-for-live");
  expect(v3.findings).toEqual([]);
  const v1 = await assess({
    "lazurio.module.json": JSON.stringify({
      ...JSON.parse(manifest(["app/v1/package.json"])),
      application: "trial",
    }),
    "app/v1/package.json": JSON.stringify({
      name: "fixture",
      scripts: { dev: "vite" },
      lazurio: { runtime: runtime({}) },
    }),
  });
  expect(v1.generation).toBe("V1");
  expect(ids(v1)).toContain("trial-not-v3");
  expect(v1.verdict).toBe("not-ready");
});

test("a Module that is only a tool of the Environment is no Application, whatever its code relies on", async () => {
  const files = readyServer();
  const declared = JSON.parse(files["lazurio.module.json"] as string);
  const result = await assess({
    ...files,
    "lazurio.module.json": JSON.stringify({
      ...declared,
      application: false,
    }),
    "app/v3/server.ts": 'spawnSync("gh", ["api", "user"]);\n',
  });
  expect(result.verdict).toBe("no-application");
  expect(result.generation).toBe("V3");
  expect(result.findings).toEqual([]);
});

test("portability notes name the owner, an address or a lease's port, and an undeclared sibling", () => {
  const notes = (source: string, slots: string[] = []) =>
    portabilityNotes({
      source,
      module: "planning",
      company: "Someone",
      ports: [23017],
      slots,
    }).map((note) => note.id);
  expect(notes('const repo = "someone/planning-data";')).toEqual([
    "portability-owner",
  ]);
  expect(notes('fetch("https://github.com/Someone/planning")')).toEqual([
    "portability-owner",
  ]);
  expect(notes('const id = "personalspace-planning-v3";')).toEqual([
    "portability-owner",
  ]);
  expect(notes('fetch("http://127.0.0.1:3000/api")')).toEqual([
    "portability-address",
  ]);
  expect(notes("Bun.serve({ port: 23017, fetch })")).toEqual([
    "portability-address",
  ]);
  expect(notes("const LIMIT = 230170;")).toEqual([]);
  expect(
    notes("const crm = process.env.LAZURIO_RUNTIME_SIBLING_CRM_ORIGIN;"),
  ).toEqual(["portability-sibling"]);
  expect(notes('readFile("../crm/db/deals.yaml")')).toEqual([
    "portability-sibling",
  ]);
  // Declared siblings, the listener's variables and other names are none.
  expect(
    notes(
      'const crm = process.env.LAZURIO_RUNTIME_SIBLING_CRM_ORIGIN;\nreadFile("../crm/db/deals.yaml");\nconst port = process.env.LAZURIO_RUNTIME_LISTENER_APP_PORT;\nconst title = "Someone\'s planning";',
      ["workspace/crm"],
    ),
  ).toEqual([]);
  expect(notes('readFile("../crm/db/x.yaml")', ["crm/db"])).toEqual([]);
  // The origin is passed only for the sibling's Module slot, never for its
  // data-only slot.
  for (const slot of ["workspace/crm/db", "crm/db"])
    expect(
      notes("const crm = process.env.LAZURIO_RUNTIME_SIBLING_CRM_ORIGIN;", [
        slot,
      ]),
    ).toEqual(["portability-sibling"]);
  expect(
    notes("const crm = process.env.LAZURIO_RUNTIME_SIBLING_CRM_ORIGIN;", [
      "crm",
    ]),
  ).toEqual([]);
});

test("portability notes come from the code that runs and do not lower the verdict", async () => {
  const files = readyServer();
  const clean = await assess(files);
  expect(clean.portability).toEqual([]);
  const tied = await assess({
    ...files,
    "app/v3/server.ts": `${files["app/v3/server.ts"]}const data = "Example/fixture-data";\nconst self = "http://localhost:4100";\nconst crm = process.env.LAZURIO_RUNTIME_SIBLING_CRM_ORIGIN;\n`,
  });
  expect(tied.verdict).toBe("ready-for-live");
  expect(tied.findings).toEqual([]);
  expect(tied.portability.map((note) => note.id)).toEqual([
    "portability-owner",
    "portability-address",
    "portability-sibling",
  ]);
  expect(tied.portability[1]?.detail).toContain("localhost:4100");
  const inTestOnly = await assess({
    ...files,
    "app/v3/tests/address.test.ts": 'fetch("http://127.0.0.1:4100/health");\n',
  });
  expect(inTestOnly.portability).toEqual([]);
});

test("the text output lists portability notes as move", async () => {
  await fixture(
    {
      ...readyServer(),
      "app/v3/server.ts":
        "const access = appAccess(request);\nconst writer = process.env.LAZURIO_RUNTIME_DATA_WRITER;\nBun.serve({ port: 4100 });\n",
    },
    async (root) => {
      const { code, text } = await runModuleReadinessCommand([
        "module",
        "readiness",
        root,
      ]);
      expect(code).toBe(0);
      expect(text).toContain("ready-for-live");
      expect(text).toContain("  move     portability-address: ");
    },
  );
});

test("a tool of the Environment gets its portability notes, its verdict unchanged", async () => {
  const files = readyServer();
  const tool = JSON.parse(files["lazurio.module.json"] ?? "{}");
  const result = await assess({
    ...files,
    "lazurio.module.json": JSON.stringify({ ...tool, application: false }),
    "app/v3/server.ts": `${files["app/v3/server.ts"]}const self = "http://127.0.0.1:4100";\n`,
  });
  expect(result.verdict).toBe("no-application");
  expect(result.portability.map((note) => note.id)).toEqual([
    "portability-address",
  ]);
});

const MiB = 1024 * 1024;
const padding = (bytes: number) => "//".padEnd(bytes, "x");
const staticApp = (source: string): Files => ({
  "lazurio.module.json": manifest(["app/v1/package.json"]),
  "app/v1/package.json": JSON.stringify({
    name: "fixture",
    packageManager: "bun@1.4.2",
    scripts: { dev: "vite", build: "vite build" },
    lazurio: {
      runtime: runtime({ build_script: "build", build_output: "dist" }),
    },
  }),
  "app/v1/bun.lock": "{}",
  "app/v1/main.ts": source,
  ".github/workflows/ci.yml": "on: push\n",
});

async function checkCommand(
  root: string,
  generation: Generation,
  verdict: Verdict,
  findings: string[],
  conditions: HostCondition["id"][] = [],
) {
  const { code, text, result } = await runModuleReadinessCommand([
    "module",
    "readiness",
    root,
    "--json",
  ]);
  expect(JSON.parse(text)).toEqual(result);
  expect(result.generation).toBe(generation);
  expect(result.hostConditions.map((item) => item.id)).toEqual(conditions);
  expect(ids(result)).toEqual(findings);
  expect(result.verdict).toBe(verdict);
  expect(code).toBe(verdict === "not-ready" ? 1 : 0);
  return result;
}

const checkStatic = (root: string, ...findings: string[]) =>
  checkCommand(
    root,
    "V1",
    findings.length ? "not-ready" : "ready-for-live",
    findings,
    ["static-app"],
  );

const call = 'Bun.spawn(["gh", "api", "user"]);';
for (const order of ["a", "z"]) {
  for (const use of [false, true]) {
    test(`runtime before optional evidence: tests sort at ${order}, command use ${use}`, async () => {
      const files = staticApp(use ? call : "document.title = 'Guide';");
      for (let n = 0; n < 4; n++)
        files[`app/v1/${order}/tests/${n}.ts`] = padding(MiB);
      await fixture(files, (root) =>
        checkStatic(root, ...(use ? ["environment-dependency"] : [])),
      );
    });
  }
}

for (const count of [1, 4]) {
  for (const extra of [0, 1]) {
    test(`runtime limit: ${count} MiB + ${extra} bytes`, async () => {
      const files = staticApp(padding(MiB + (count === 1 ? extra : 0)));
      for (let n = 1; n < count; n++)
        files[`app/v1/part${n}.ts`] = padding(MiB);
      if (count === 4 && extra) files["app/v1/z.ts"] = ";";
      await fixture(files, async (root) => {
        const result = await checkStatic(
          root,
          ...(extra ? ["source-incomplete"] : []),
        );
        if (extra) {
          const message = result.findings[0]?.message;
          expect(message).toContain(
            count === 1 ? "app/v1/main.ts" : "app/v1/z.ts",
          );
          expect(message).toContain(count === 1 ? "1 MiB" : "4 MiB");
          expect(message).not.toContain(count === 1 ? "4 MiB" : "1 MiB");
        }
      });
    });
  }
}

const display = `
  // Run gh api to try the example.
  document.title = "gh api";
  const labels = ["gh", "wacli"];
  document.body.textContent = labels.join(", ");
`;

test("only the committed declarations, comments and display text count", async () => {
  await fixture(staticApp(display), async (root) => {
    await checkStatic(root);
    await writeFile(join(root, "app/v1/main.ts"), call);
    await writeFile(join(root, "app/v1/package.json"), "{}");
    await writeFile(join(root, "lazurio.module.json"), manifest([]));
    await git(root, "add", "-A");
    await checkStatic(root);
  });
});

test("a displayed command also used by the app still blocks, with its location", async () => {
  await fixture(
    staticApp(`${display}\nexec("gh api example");`),
    async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      const message = result.findings[0]?.message;
      expect(message).toContain("GitHub sign-in");
      expect(message).toContain("app/v1/main.ts:7");
      expect(message).not.toContain("example");
    },
  );
});

for (const generation of ["V1", "V3"] as const) {
  test(`local executable in a process array blocks ${generation} at the use site`, async () => {
    const source =
      '// gh api user\nconst tool = "gh";\nBun.spawn([tool, "api", "sample-value"]);\n';
    const files = generation === "V1" ? staticApp(source) : readyServer();
    if (generation === "V3")
      files["app/v3/server.ts"] = source + files["app/v3/server.ts"];
    await fixture(files, async (root) => {
      const result = await checkCommand(
        root,
        generation,
        "not-ready",
        ["environment-dependency"],
        generation === "V1" ? ["static-app"] : [],
      );
      const message = result.findings[0]?.message;
      expect(message).toContain("GitHub sign-in");
      expect(message).toContain(
        generation === "V1" ? "app/v1/main.ts:3" : "app/v3/server.ts:3",
      );
      expect(message).not.toContain("sample-value");
    });
  });
}

for (const [tool, invocation, kind] of [
  ["wacli", 'Bun.spawnSync([tool, "list"])', "Integrations"],
  ["gh", 'spawn(tool, ["api"])', "GitHub sign-in"],
  ["gh api sample-value", "exec(tool)", "GitHub sign-in"],
] as const) {
  test(`local executable displayed and used by ${invocation}`, async () => {
    await fixture(
      staticApp(
        `const tool = "${tool}";\ndocument.title = tool;\n${invocation};`,
      ),
      async (root) => {
        const result = await checkStatic(root, "environment-dependency");
        const message = result.findings[0]?.message;
        expect(message).toContain(kind);
        expect(message).toContain("app/v1/main.ts:3");
        expect(message).not.toContain("sample-value");
      },
    );
  });
}

test("a displayed local executable is distinct from a shadowing constant", async () => {
  await fixture(
    staticApp(`// gh api
    const tool = "gh";
    document.title = tool;
    { const tool = "echo"; Bun.spawn([tool, "hello"]); }`),
    (root) => checkStatic(root),
  );
});

const caption = 'const tool = "gh api user"; document.title = tool;';
const localRun = '{ const tool = "echo"; Bun.spawn([tool, "hello"]); }';

for (const generation of ["V1", "V3"] as const) {
  for (const [label, source] of [
    ["inner call", `${caption} ${localRun}`],
    [
      "renamed inner call",
      `${caption} ${localRun.replaceAll("tool", "local")}`,
    ],
    [
      "outer call first",
      `const tool = "echo"; Bun.spawn([tool]); { ${caption} }`,
    ],
    [
      "separate functions",
      `function run() { ${localRun} } function help() { ${caption} }`,
    ],
    [
      "nested list",
      `const tool = ["gh", "wacli"]; { const tool = "Help"; document.title = tool; } document.body.innerText = tool.join();`,
    ],
  ] as const) {
    test(`display binding in ${generation}: ${label}`, async () => {
      const files = generation === "V1" ? staticApp(source) : readyServer();
      if (generation === "V3")
        files["app/v3/server.ts"] = `${source}\n${files["app/v3/server.ts"]}`;
      await fixture(files, (root) =>
        checkCommand(
          root,
          generation,
          "ready-for-live",
          [],
          generation === "V1" ? ["static-app"] : [],
        ),
      );
    });
  }
}

for (const [use, finding] of [
  ["function run() { exec(tool); }", "environment-dependency"],
  ["function share() { delegate(tool); }", "source-incomplete"],
  ["delegate({ tool });", "source-incomplete"],
  ["export { tool as label };", "source-incomplete"],
  ["delegate(document.title);", "source-incomplete"],
] as const) {
  test(`display binding keeps a real use: ${use}`, async () => {
    await fixture(staticApp(`${caption} ${localRun} ${use}`), (root) =>
      checkStatic(root, finding),
    );
  });
}

test("an unresolved name cannot hide a real use of a display binding", async () => {
  await fixture(
    staticApp(`const endpoint = "docs.tailnet.example";
      document.title = endpoint;
      function unrelated() { return options.endpoint; }
      fetch(endpoint);`),
    (root) => checkStatic(root, "environment-dependency"),
  );
});

for (const generation of ["V1", "V3"] as const) {
  for (const invocation of [
    'Bun.spawn([tool + "", "api", "user"]);',
    'Bun.spawn([getTool(), "api"]);',
    'Bun.spawnSync([getTool(), "list"]);',
    'spawn(tool + "", ["api"]);',
    'spawnSync(getTool(), ["list"]);',
    "exec(getTool());",
    'execSync(tool + "");',
    'execFile(getTool(), ["list"]);',
    'execFileSync(tool + "", ["list"]);',
  ]) {
    test(`computed executable in ${generation}: ${invocation}`, async () => {
      const source = `const tool = "gh";\n${invocation}\n`;
      const files = generation === "V1" ? staticApp(source) : readyServer();
      if (generation === "V3")
        files["app/v3/server.ts"] = source + files["app/v3/server.ts"];
      await fixture(files, async (root) => {
        const result = await checkCommand(
          root,
          generation,
          "not-ready",
          ["source-incomplete"],
          generation === "V1" ? ["static-app"] : [],
        );
        const message = result.findings[0]?.message;
        expect(message).toContain(
          generation === "V1" ? "app/v1/main.ts" : "app/v3/server.ts",
        );
        expect(message).toContain("cannot determine the executable at line 2");
        expect(message).not.toContain("getTool");
      });
    });
  }
}

test("a computed executable and a known dependency are both reported", async () => {
  await fixture(
    staticApp(
      'const tool = "gh";\nBun.spawn([getTool(), "api"]);\nBun.spawn([tool, "api"]);',
    ),
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain(
        "GitHub sign-in at app/v1/main.ts:3",
      );
      expect(result.findings[1]?.message).toContain("executable at line 2");
    },
  );
});

test("regex text is not a computed executable", async () => {
  await fixture(
    staticApp(`const pattern = /ok/;
    pattern.exec(getText());
    /ok/.exec("gh");
    new RegExp("ok").exec(text.trim());`),
    (root) => checkStatic(root),
  );
});

test("a local constructor cannot exempt a computed executable", async () => {
  await fixture(
    staticApp('function run(RegExp) { new RegExp("ok").exec(getTool()); }'),
    (root) => checkStatic(root, "source-incomplete"),
  );
});

test("a regex input is not a local executable", async () => {
  await fixture(
    staticApp(`function match(text) {
      const pattern = /word/;
      return /word/.exec(text) || pattern.exec(text);
    }`),
    (root) => checkStatic(root),
  );
});

test("an unresolved local executable blocks without quoting its value", async () => {
  await fixture(
    staticApp('let tool = "gh";\nBun.spawn([tool, "sample-value"]);'),
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      const message = result.findings[0]?.message;
      expect(message).toContain("line 2");
      expect(message).not.toContain("sample-value");
    },
  );
});

test("a re-export pulls in a test-shaped helper before unrelated tests", async () => {
  await fixture(
    {
      ...staticApp('import /* local */ "./scripts/link";'),
      "app/v1/scripts/link.ts": 'export * from "../tests/helper.spec";',
      "app/v1/tests/helper.spec.ts": call,
      ...Object.fromEntries(
        [1, 2, 3, 4].map((n) => [`app/v1/a/tests/${n}.ts`, padding(MiB)]),
      ),
    },
    async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      expect(result.findings[0]?.message).toContain("tests/helper.spec.ts:1");
    },
  );
});

for (const source of [
  'import "./missing";',
  'require("../missing.js");',
  "import(path);",
  'import "../../../outside";',
  'const command = "gh api"; delegate(command);',
  'const labels = ["gh", "wacli"]; document.body.textContent = labels.join(); delegate(labels);',
  "const broken = (",
]) {
  test(`unknown runtime input blocks: ${source}`, async () => {
    await fixture(staticApp(source), async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain("app/v1/main.ts");
    });
  });
}

test("a missing Git source object is not an empty source", async () => {
  await fixture(staticApp(call), async (root) => {
    const hash = await git(root, "rev-parse", "HEAD:app/v1/main.ts");
    const path = join(root, ".git", "objects", hash.slice(0, 2), hash.slice(2));
    await rename(path, `${path}.unavailable`);
    const result = await checkStatic(root, "source-incomplete");
    expect(result.findings[0]?.message).toContain("app/v1/main.ts");
    expect(result.findings[0]?.message).toContain("Git");
  });
});

test("command contracts for V0, V2, V3 and V4", async () => {
  await fixture({ "lazurio.module.json": manifest([]) }, (root) =>
    checkCommand(root, "V0", "no-application", []),
  );
  const files = staticApp("export {}");
  const pkg = JSON.parse(files["app/v1/package.json"] as string);
  pkg.lazurio.runtime.required_module_slots = [
    "workspace/jobs/db",
    "workspace/stock",
  ];
  await fixture(
    {
      ...files,
      "app/v1/package.json": JSON.stringify(pkg),
      "data/v2/text.md": "Hello",
    },
    (root) =>
      checkCommand(
        root,
        "V2",
        "ready-for-live",
        [],
        ["static-app", "data-sibling", "api-sibling"],
      ),
  );
  for (const generation of ["V3", "V4"] as const) {
    const server = readyServer();
    if (generation === "V4")
      server["app/v3/package.json"] = serverPackage({
        "@lazurio/module-kit": "0.4.0",
        mysql2: "3.0.0",
      });
    await fixture(server, (root) =>
      checkCommand(root, generation, "ready-for-live", []),
    );
    server["app/v3/server.ts"] = "appAccess(request);";
    delete server["app/v3/tests/contract.test.ts"];
    await fixture(server, (root) =>
      checkCommand(root, generation, "not-ready", [
        "contract-tests",
        "writer-guard",
      ]),
    );
  }
});
test("a failed Git tree read blocks a trial", async () => {
  const files = readyServer();
  files["lazurio.module.json"] = JSON.stringify({
    ...JSON.parse(files["lazurio.module.json"] as string),
    application: "trial",
  });
  await fixture(files, async (root) => {
    const hash = await git(root, "rev-parse", "HEAD:app/v3/tests");
    const path = join(root, ".git", "objects", hash.slice(0, 2), hash.slice(2));
    await rename(path, `${path}.unavailable`);
    await checkCommand(root, "V3", "not-ready", [
      "git-unavailable",
      "source-incomplete",
    ]);
  });
});

test("a committed link cannot supply runtime evidence", async () => {
  await fixture(staticApp('import "./scripts/link";'), async (root) => {
    await mkdir(join(root, "app/v1/scripts"));
    await symlink(
      "../../../../outside.ts",
      join(root, "app/v1/scripts/link.ts"),
    );
    await git(root, "add", "-A");
    await git(root, "commit", "-qm", "link");
    await checkStatic(root, "source-incomplete");
  });
});

test("comments and display-only text do not hide other uses", async () => {
  await fixture(
    staticApp(`/* gh api */ document.title = "gh api"; // gh api
document.body.textContent = "wacli send";
`),
    (root) => checkStatic(root),
  );
  await fixture(
    staticApp(`const cmd = "gh api"; document.title = cmd; exec(cmd);
    Bun.spawn(["wacli", "send"]); const p = process.env.HOME;
    fetch("https://app.browser.example.lazurio.io");
  `),
    async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      expect(result.findings[0]?.message).toContain(
        "GitHub sign-in, Integrations, files, network",
      );
    },
  );
});

test("an unknown source and an independent dependency are both reported", async () => {
  await fixture(
    { ...staticApp(call), "app/v1/bad.ts": padding(MiB + 1) },
    (root) => checkStatic(root, "environment-dependency", "source-incomplete"),
  );
});

test("an inline label list joined into a title is text", async () => {
  await fixture(
    staticApp('document.title = ["executor", "Example"].join(" / ");'),
    (root) => checkStatic(root),
  );
  await fixture(staticApp('execFile("gh");'), (root) =>
    checkStatic(root, "environment-dependency"),
  );
});

test("imports of source through a cycle count once, even with a newline in a path", async () => {
  await fixture(
    {
      ...staticApp('import "./tests/first";'),
      "app/v1/tests/first.ts": 'require("./second\\npart");',
      "app/v1/tests/second\npart.ts":
        'import "./first"; Bun.spawnSync(["executor","tools"]);',
    },
    (root) => checkStatic(root, "environment-dependency"),
  );
});

test("reading a displayed value back is not display-only evidence", async () => {
  await fixture(
    staticApp('document.title = "gh api"; delegate(document.title);'),
    (root) => checkStatic(root, "source-incomplete"),
  );
});

test("asset imports do not mask unresolved runtime imports", async () => {
  await fixture(
    { ...staticApp('import "./guide.txt?raw";'), "app/v1/guide.txt": "Guide" },
    (root) => checkStatic(root),
  );
  await fixture(staticApp('import "./missing.ts?raw";'), (root) =>
    checkStatic(root, "source-incomplete"),
  );
  await fixture(staticApp('import "/outside.ts";'), (root) =>
    checkStatic(root, "source-incomplete"),
  );
});

test("parallel Git batches yield to the caller and keep their original tree", async () => {
  const path = "app/v1/main.ts";
  const original = padding(256 * 1024);
  await fixture(staticApp(original), async (root) => {
    const first = (await committedTree(root))?.find(
      (entry) => entry.path === path,
    );
    if (!first) throw new Error("Missing first committed source");
    await writeFile(join(root, path), call);
    await git(root, "commit", "-qam", "change the runtime");
    const second = (await committedTree(root))?.find(
      (entry) => entry.path === path,
    );
    if (!second) throw new Error("Missing second committed source");

    const readers = [sourceReader(root), sourceReader(root)] as const;
    const pending = [readers[0].read([first]), readers[1].read([second])];
    const completedInline = readers.some((reader) => reader.files.has(path));
    await Promise.all(pending);
    expect(completedInline).toBe(false);
    expect(readers[0].files.get(path)).toBe(original);
    expect(readers[1].files.get(path)).toBe(call);
  });
});

const catalog = `export const choices = [
  { id: "gh", title: "gh", selected: true },
  { id: "wacli", title: "wacli", selected: false },
] as const;`;
const panel = `import { choices as cards } from "./catalog";
const active = cards.find(row => row.selected);
document.title = active?.title ?? "Tools";
`;
function catalogApp(extra = ""): Files {
  const labels = `
document.body.textContent = cards[0].id;
document.body.innerText = cards[1].id;
document.title = cards[1].title;`;
  return { ...staticApp(panel + extra + labels), "app/v1/catalog.ts": catalog };
}

test("catalog: text and a local picker across a named import", async () => {
  await fixture(catalogApp(), (root) => checkStatic(root));
  await fixture({ ...staticApp(panel), "app/v1/catalog.ts": catalog }, (root) =>
    checkStatic(root, "source-incomplete"),
  );
  await fixture(
    catalogApp(
      'button.onclick = () => { document.body.hidden = active?.id !== "example"; };',
    ),
    (root) => checkStatic(root),
  );
  await fixture(
    {
      ...catalogApp(),
      "app/v1/catalog.ts": catalog.replace(
        'title: "gh"',
        'title: "gh api example"',
      ),
      "app/v1/label.tsx": `import { choices } from "./catalog";
      const label = <button aria-label={choices[0].title}>{choices[1].title}</button>;`,
    },
    (root) => checkStatic(root),
  );
});

test("catalog: a second reader can call a service and still leave a handler unresolved", async () => {
  await fixture(
    {
      ...catalogApp('import "./tests/helper";'),
      "app/v1/tests/helper.ts": `import { choices } from "../catalog";
execFile(choices[0].id);
button.onclick = () => forward(choices[1].title);`,
    },
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain(
        "GitHub sign-in at app/v1/tests/helper.ts:2",
      );
      expect(result.findings[1]?.message).toContain("app/v1/tests/helper.ts:3");
      expect(result.findings[1]?.message).toContain("app/v1/catalog.ts");
      expect(JSON.stringify(result)).not.toContain("wacli");
    },
  );
});

test("catalog: an unknown click destination names the read, without its value", async () => {
  await fixture(
    catalogApp("button.onclick = () => forward(active?.id);"),
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain("app/v1/main.ts:4");
      expect(result.findings[0]?.message).not.toContain("wacli");
    },
  );
});

test("catalog: no reader, opaque access or a second escape cannot prove display", async () => {
  for (const extra of [
    "export { cards as other };",
    "cards[0].id = next;",
    "button.onclick = () => share({ active });",
    "forward(active[key]);",
    "forward(document.title);",
    "import * as other from './catalog'; forward(other);",
    "import('./catalog').then(share);",
    "cards.find(row => share(row.id));",
    "const alias = active; forward(alias);",
  ])
    await fixture(catalogApp(extra), (root) =>
      checkStatic(root, "source-incomplete"),
    );
  await fixture(
    { ...catalogApp(), "app/v1/main.ts": 'import "./catalog";' },
    (root) => checkStatic(root, "source-incomplete"),
  );
});

test("catalog: a click can select a row locally, but cannot export its value", async () => {
  const local = `import { choices } from "./catalog";
    const selectedId = "wacli";
    document.title = choices[0].title;
    button.onclick = () => {
      const row = choices.find(item => item.id === selectedId);
      document.body.textContent = row?.title ?? "Tools";
    };`;
  const files = { ...catalogApp(), "app/v1/main.ts": local };
  await fixture(files, (root) => checkStatic(root));
  await fixture(
    {
      ...files,
      "app/v1/main.ts": local.replace('const selectedId = "wacli";', ""),
    },
    (root) => checkStatic(root, "source-incomplete"),
  );
  for (const other of [
    "forward(document.body.textContent);",
    'forward(document.body["textContent"]);',
    'export * from "./catalog";',
    'const { choices } = require("./catalog");',
    'import {choices} from "./catalog"; choices[0].title = "changed";',
  ])
    await fixture({ ...files, "app/v1/other.ts": other }, (root) =>
      checkStatic(root, "source-incomplete"),
    );
});

test("catalog: a displayed address used by another reader is a network dependency", async () => {
  const files = {
    ...staticApp(
      'import { rows } from "./data"; document.title = rows[0].label;',
    ),
    "app/v1/data.ts":
      'export const rows = [{ label: "https://demo.tailnet.invalid" }];',
    "app/v1/send.ts":
      'import { rows as copy } from "./data";\nfetch(copy[0].label);',
  };
  await fixture(files, async (root) => {
    const result = await checkStatic(root, "environment-dependency");
    expect(result.findings[0]?.message).toContain(
      "network at app/v1/send.ts:2",
    );
    expect(JSON.stringify(result)).not.toContain("demo.tailnet");
  });
  await fixture(
    { ...files, "app/v1/extra.ts": "import './missing';" },
    (root) => checkStatic(root, "environment-dependency", "source-incomplete"),
  );
});

test("catalog: an unsupported row or a shadowed destination stays unknown", async () => {
  for (const data of [
    catalog.replace("selected: true", "...extra"),
    catalog.replace("selected: true", "get selected() { return true; }"),
    catalog.replace("selected: true", 'title: "another"'),
    catalog.replace("const choices", "let choices"),
  ])
    await fixture({ ...catalogApp(), "app/v1/catalog.ts": data }, (root) =>
      checkStatic(root, "source-incomplete"),
    );
  await fixture(catalogApp("const document = custom;"), (root) =>
    checkStatic(root, "source-incomplete"),
  );
});

test("catalog: the last property needs evidence with or without a comma", async () => {
  for (const tail of ["", ","]) {
    const data = `export const rows = [{ enabled: true, option: "gh"${tail} }];`;
    const files = {
      ...staticApp(
        'import { rows } from "./data"; button.onclick = () => share(rows[0].option);',
      ),
      "app/v1/data.ts": data,
    };
    await fixture(files, (root) => checkStatic(root, "source-incomplete"));
    await fixture(
      {
        ...files,
        "app/v1/main.ts":
          'import { rows } from "./data"; const chosen = rows.find(row => row.enabled);',
      },
      async (root) => {
        const result = await checkStatic(root, "source-incomplete");
        expect(result.findings[0]?.message).toContain(
          "cannot trace the selection",
        );
      },
    );
  }
});

const menuImport = 'import { menu } from "./menu";\n';
function menuApp(data: string, use: string): Files {
  return {
    ...staticApp(menuImport + use),
    "app/v1/menu.ts": `export const menu = [\n${data}\n];`,
  };
}

test("catalog: every marked literal needs its own reader", async () => {
  for (const data of [
    '{ title: "gh api sample",\n note: "~/note" }',
    '{ title: "gh api sample" },\n{ title: "gh api sample" }',
  ]) {
    await fixture(
      menuApp(data, "document.title = menu[0].title;"),
      async (root) => {
        const result = await checkStatic(root, "source-incomplete");
        expect(result.findings[0]?.message).toContain("app/v1/menu.ts:3");
      },
    );
  }
  await fixture(
    menuApp(
      '{ url: "https://demo.tailnet.invalid",\n note: "~/note" }',
      "fetch(menu[0].url);",
    ),
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[1]?.message).toContain("app/v1/menu.ts:3");
    },
  );
});

test("catalog: a nested unknown call is not a direct network use", async () => {
  for (const direct of [false, true]) {
    const files = menuApp(
      '{ url: "https://demo.tailnet.invalid" }',
      `${direct ? "fetch(menu[0].url);" : ""}
button.onclick = () => fetch(choose(menu[0].url));`,
    );
    await fixture(files, async (root) => {
      const result = await checkStatic(
        root,
        ...(direct ? ["environment-dependency"] : []),
        "source-incomplete",
      );
      expect(result.findings.at(-1)?.message).toContain("app/v1/main.ts:3");
    });
  }
});

const options = '{ tag: "gh" }, { tag: "wacli" }';
test("catalog: clicking a button highlights one card or hides a row", async () => {
  for (const action of ["highlight", "filter"]) {
    const update = (element: string, index: number, key: string) =>
      action === "highlight"
        ? `${element}.classList.toggle("current", menu[${index}].tag === "${key}");`
        : `${element}.hidden = menu[${index}].tag !== "${key}";`;
    const click = (key: string) =>
      `() => { ${update("a", 0, key)} ${update("b", 1, key)} }`;
    const element = action === "highlight" ? "button" : "li";
    const source = `const a=document.createElement("${element}"), b=document.createElement("${element}");
document.body.append(a,b);
a.onclick = ${click("gh")};
b.onclick = ${click("wacli")};`;
    await fixture(menuApp(options, source), (root) => checkStatic(root));
    for (const extra of [
      "share(a);",
      "a.onclick=()=>forward(menu[0].tag);",
      "send(b.hidden);",
      "const document = other;",
    ])
      await fixture(menuApp(options, source + extra), (root) =>
        checkStatic(root, "source-incomplete"),
      );
  }
});

test("catalog: a filter visits both keys and preserves row identity", async () => {
  const local =
    'const list = menu.filter(x => x.tag === "wacli");\ndocument.title = list[0].tag;';
  await fixture(menuApp(options, local), (root) => checkStatic(root));
  for (const select of [
    'menu.filter(x => x.tag === "gh")[0]',
    'menu.find(x => x.tag === "gh")',
    "menu[0]",
  ]) {
    await fixture(
      menuApp(options, `const hit = ${select};\nexecFile(hit.tag);`),
      async (root) => {
        const result = await checkStatic(
          root,
          "environment-dependency",
          "source-incomplete",
        );
        expect(result.findings[0]?.message).toContain(
          "GitHub sign-in at app/v1/main.ts:3",
        );
        expect(result.findings[0]?.message).not.toContain("Integrations");
      },
    );
  }
});

test("catalog: local and imported helpers forward a field directly", async () => {
  for (const imported of [false, true]) {
    const fn = "function load(url: string) {\nreturn fetch(url);\n}";
    const files = menuApp(
      '{ url: "https://demo.tailnet.invalid" }',
      `document.title = menu[0].url;
${imported ? 'import { openCard as load } from "./tests/helper";' : fn}
button.onclick = () => load(menu[0].url);`,
    );
    if (imported)
      files["app/v1/tests/helper.ts"] =
        `export ${fn.replace("load", "openCard")}`;
    await fixture(files, async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      expect(result.findings[0]?.message).toContain(
        imported
          ? "network at app/v1/tests/helper.ts:2"
          : "network at app/v1/main.ts:4",
      );
    });
  }
});

test("catalog: both labels and both controls have local readers", async () => {
  const panel = `const a = document.createElement("button");
const b = document.createElement("button");
a.textContent = menu[0].title;
b.textContent = menu[1].title;
document.body.append(a,b);
a.onclick = () => {
  a.classList.toggle("selected", menu[0].id === "gh");
  b.classList.toggle("selected", menu[1].id === "gh");
};
b.onclick = () => {
  a.classList.toggle("selected", menu[0].id === "wacli");
  b.classList.toggle("selected", menu[1].id === "wacli");
};`;
  const data = '{id:"gh", title:"gh"}, {id:"wacli", title:"wacli"}';
  await fixture(menuApp(data, panel), (root) => checkStatic(root));
  await fixture(
    menuApp(data, panel.replace("menu[1].title", "menu[0].title")),
    (root) => checkStatic(root, "source-incomplete"),
  );
  await fixture(
    menuApp(data, `${panel}\nBun.spawn([menu[0].id, "list"]);`),
    (root) => checkStatic(root, "environment-dependency", "source-incomplete"),
  );
});

test("catalog: an opaque helper still needs evidence", async () => {
  for (const body of [
    "function load(url) { return fetch(choose(url)); }",
    "function load(url) { forward(url); return fetch(url); }",
    "function load(url) { return other(url); }",
    "function load(url) { return fetch(url); } const fetch = other;",
  ]) {
    await fixture(
      menuApp(
        '{url:"https://demo.tailnet.invalid"}',
        `${body}\nload(menu[0].url);`,
      ),
      (root) => checkStatic(root, "source-incomplete"),
    );
  }
});

const addressRow = '{ url: "https://demo.tailnet.invalid" }';
const showAddress = "document.title = menu[0].url;\n";

test("catalog: direct reads of the displayed property agree across spellings", async () => {
  for (const read of [
    "document.title",
    'document["title"]',
    "document?.title",
    "(document).title",
    '((document))?.["title"]',
    '(document)?.[("title")]',
  ]) {
    await fixture(
      menuApp(
        addressRow,
        `${showAddress}button.onclick = () => fetch(${read});`,
      ),
      (root) => checkStatic(root, "source-incomplete"),
    );
  }
  await fixture(
    {
      ...menuApp(addressRow, "document.body.textContent = menu[0].url;"),
      "app/v1/other.ts": "deliver((document?.body)?.textContent);",
    },
    (root) => checkStatic(root, "source-incomplete"),
  );
});

test("catalog: optional readback remains uncertain beside a known call", async () => {
  await fixture(
    menuApp(
      addressRow,
      `${showAddress}fetch(menu[0].url);\nbutton.onclick = () => deliver(document?.title);`,
    ),
    async (root) => {
      const report = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(report.findings[0]?.message).toContain("app/v1/main.ts:3");
      expect(report.findings[1]?.message).toContain("app/v1/main.ts:2");
      expect(JSON.stringify(report)).not.toContain("demo.tailnet");
    },
  );
});

test("catalog: a named helper is defined by its operation, even when named open", async () => {
  for (const name of ["open", "send"]) {
    for (const action of ["fetch", "deliver"]) {
      const files = {
        ...menuApp(
          addressRow,
          `${showAddress}import { ${name} } from "./helper";
button.onclick = () => ${name}(menu[0].url);`,
        ),
        "app/v1/helper.ts": `export function ${name}(value: string) {
  return ${action}(value);
}`,
      };
      await fixture(files, async (root) => {
        const report = await checkStatic(
          root,
          action === "fetch" ? "environment-dependency" : "source-incomplete",
        );
        expect(report.findings[0]?.message).toContain("app/v1/helper.ts:2");
        expect(JSON.stringify(report)).not.toContain("demo.tailnet");
      });
    }
  }
});

test("catalog: a name alone cannot establish a second operation", async () => {
  for (const call of [
    'import {open} from "./helper"; open(menu[0].url);',
    "plugin.open(menu[0].url);",
  ]) {
    await fixture(
      {
        ...menuApp(addressRow, `${showAddress}fetch(menu[0].url);\n${call}`),
        "app/v1/helper.ts": "export function open(x) { return deliver(x); }",
      },
      (root) =>
        checkStatic(root, "environment-dependency", "source-incomplete"),
    );
  }
  await fixture(
    menuApp(
      '{path:"~/sample"}',
      'import {open} from "node:fs/promises"; open(menu[0].path);',
    ),
    (root) => checkStatic(root, "environment-dependency"),
  );
});

test("catalog: local comparisons accept only a literal or a proven constant", async () => {
  for (const [decl, target, local] of [
    ['const key = "gh";', "key", true],
    ["", '"gh"', true],
    ['let key = "gh";', "key", false],
    ["const key = choose();", "key", false],
    ["", "key", false],
  ] as const) {
    await fixture(
      menuApp(
        options,
        `const b=document.createElement("button");
${decl}
document.body.append(b);
b.onclick = () => {
 b.hidden = menu[0].tag !== ${target};
 document.title = menu[1].tag;
};`,
      ),
      (root) =>
        local ? checkStatic(root) : checkStatic(root, "source-incomplete"),
    );
  }
});

test("catalog: a second binding of the display owner leaves its use unresolved", async () => {
  for (const use of [
    "const page = document;\nbutton.onclick = () => deliver(page.title);",
    "button.onclick = () => { const { title } = document; fetch(title); };",
    "const { title: label } = (document); deliver(label);",
    "let copy; copy = document; deliver(copy.title);",
    "deliver(document);",
  ]) {
    await fixture(menuApp(addressRow, showAddress + use), async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain("app/v1/menu.ts:2");
      expect(result.findings[0]?.message).toContain("app/v1/main.ts:3");
      expect(JSON.stringify(result)).not.toContain("demo.tailnet");
    });
  }
});

test("catalog: copying the display owner in another file preserves both findings", async () => {
  await fixture(
    {
      ...menuApp(addressRow, `${showAddress}fetch(menu[0].url);`),
      "app/v1/other.ts":
        "const view = document; button.onclick = () => send(view.title);",
    },
    async (root) => {
      const report = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(report.findings[0]?.message).toContain("app/v1/main.ts:3");
      expect(report.findings[1]?.message).toContain("app/v1/other.ts:1");
    },
  );
  await fixture(
    menuApp(
      addressRow,
      'document.body.textContent = menu[0].url;\nconst { textContent: label } = document["body"]; deliver(label);',
    ),
    (root) => checkStatic(root, "source-incomplete"),
  );
});

test("catalog: a different receiver or property leaves a local title alone", async () => {
  for (const use of [
    "",
    "const {lang} = document;",
    "const other = document.body; deliver(other.textContent);",
    "function unrelated(document) { const other = document; deliver(other.title); }",
  ])
    await fixture(menuApp(addressRow, showAddress + use), (root) =>
      checkStatic(root),
    );
});

const page = "app/v1/src/pages/index.astro";
const greeting = "app/v1/src/scripts/greeting.ts";
const heading = `<h1 id="greeting"></h1>
<script>
  import { greeting } from "../scripts/greeting";
  const heading = document.getElementById("greeting");
  if (heading) heading.textContent = greeting;
</script>`;

test("a page script brings its local helper into the runtime", async () => {
  const files = {
    ...staticApp(""),
    [page]: heading,
    [greeting]: 'export const greeting = "Welcome";',
    "app/v1/src/scripts/dev.ts": call,
  };
  await fixture(files, (root) => checkStatic(root));
  await fixture(
    {
      ...files,
      [greeting]: `${files[greeting]}\nforward("gh api example");`,
    },
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain(greeting);
      expect(result.findings[0]?.message).toContain("line 2");
    },
  );
});

test("a script in a shared component keeps both findings", async () => {
  const component =
    '---\nimport Heading from "../components/Heading.astro";\n---\n<Heading />';
  await fixture(
    {
      ...staticApp(""),
      [page]: component,
      "app/v1/src/pages/about.astro": component,
      "app/v1/src/components/Heading.astro": heading.replace(
        "</script>",
        '  forward("gh api example");\n</script>',
      ),
      [greeting]: 'export { greeting } from "./nested";',
      "app/v1/src/scripts/nested.ts": `export const greeting = "Hello";\n${call}`,
    },
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain("nested.ts:2");
      expect(result.findings[1]?.message).toContain("Heading.astro");
      expect(result.findings[1]?.message).toContain("line 6");
    },
  );
});

test("page inputs keep the source limits and explain missing evidence", async () => {
  for (const [files, reason] of [
    [{ [page]: heading }, "unresolved"],
    [{ [page]: heading, [greeting]: padding(MiB + 1) }, "1 MiB"],
    [
      {
        [page]: heading,
        ...Object.fromEntries(
          [1, 2, 3, 4].map((n) => [`app/v1/lib${n}.ts`, padding(MiB)]),
        ),
      },
      "4 MiB",
    ],
    [{ [page]: "<script src={target}></script>" }, "page script"],
    [{ [page]: "<script>import(name)</script>" }, "unresolved import"],
    [{ [page]: '<script>import "@/tools"</script>' }, "unresolved page import"],
    [
      {
        [page]: heading,
        [greeting]: 'export { greeting } from "../bridge";',
        "app/v1/src/bridge.ts": 'export { greeting } from "@/messages";',
      },
      "bridge.ts (unresolved page import at line 1)",
    ],
    [{ [page]: '<script>document.title = "Hello";' }, "missing script end"],
  ] as const) {
    await fixture({ ...staticApp(""), ...files }, async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain(reason);
    });
  }
});
test("literal script sources, inline code and unrelated page text", async () => {
  await fixture(
    {
      ...staticApp(""),
      [page]: '<p>gh api</p><script is:inline>document.title="gh api"</script>',
    },
    (root) => checkStatic(root),
  );
  await fixture(
    {
      ...staticApp(""),
      [page]: '<script src="../scripts/greeting.ts"></script>',
      [greeting]: call,
    },
    (root) => checkStatic(root, "environment-dependency"),
  );
  await fixture(
    {
      ...staticApp(""),
      [page]: `<script is:inline>\n${call}</script><script>forward("gh api")</script>`,
    },
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain("index.astro:2");
    },
  );
});

test("a browser-relative inline import cannot be proved from the component path", async () => {
  await fixture(
    {
      ...staticApp(""),
      [page]: heading.replace("<script>", "<script is:inline>"),
      [greeting]: 'export const greeting = "Welcome";',
    },
    (root) => checkStatic(root, "source-incomplete"),
  );
});

test("a large template cannot displace an existing runtime dependency", async () => {
  await fixture(
    {
      ...staticApp('import "./scripts/client";'),
      "app/v1/scripts/client.ts": call + padding(MiB - call.length),
      "app/v1/a.ts": padding(MiB),
      "app/v1/b.ts": padding(MiB),
      "app/v1/c.ts": padding(MiB - 100),
      [page]: "<p>Welcome</p>".repeat(100),
    },
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain("scripts/client.ts:1");
      expect(result.findings[1]?.message).toContain(
        "index.astro (exceeds the 4 MiB",
      );
    },
  );
});

test("ambiguous page imports do not pick an extension by order", async () => {
  const files = {
    ...staticApp(""),
    [page]: heading,
    [greeting]: 'export const greeting = "Welcome";',
    "app/v1/src/scripts/greeting.js":
      'export const greeting = "Hello";\nforward("gh api example");',
  };
  await fixture(files, async (root) => {
    const result = await checkStatic(root, "source-incomplete");
    expect(result.findings[0]?.message).toContain(page);
    expect(result.findings[0]?.message).toContain(
      "ambiguous relative import at line 3",
    );
  });
  await fixture(
    { ...files, [page]: heading.replace('/greeting"', '/greeting.js"') },
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain(
        "greeting.js (cannot determine",
      );
    },
  );
  await fixture(
    { ...files, [page]: heading.replace('/greeting"', '/greeting.ts"') },
    (root) => checkStatic(root),
  );
});

test("a nested collision keeps a separate known dependency", async () => {
  await fixture(
    {
      ...staticApp(call),
      [page]: heading,
      [greeting]: 'export { greeting } from "./message";',
      "app/v1/src/scripts/message.ts": 'export const greeting = "Hello";',
      "app/v1/src/scripts/message.js": 'export const greeting = "Welcome";',
    },
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain("main.ts:1");
      expect(result.findings[1]?.message).toContain(greeting);
      expect(result.findings[1]?.message).toContain(
        "ambiguous relative import at line 1",
      );
    },
  );
});

test("route segments are not development directories", async () => {
  const files = {
    ...staticApp(""),
    "app/v1/docs/example.astro": `<script>${call}</script>`,
    "app/v1/tests/fixture/src/pages/index.astro": `<script>${call}</script>`,
    "app/v1/src/pages/docs/develop.ts": call,
  };
  const docs = "app/v1/src/pages/docs/index.astro";
  await fixture(
    {
      ...files,
      [docs]:
        '<h1>Welcome</h1>\n<script>\nforward("gh api example");\n</script>',
    },
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain(docs);
      expect(result.findings[0]?.message).toContain("line 3");
    },
  );
  await fixture(
    {
      ...files,
      "app/v1/site/src/pages/scripts/index.astro": heading.replace(
        "../scripts",
        "../../../../src/scripts",
      ),
      [greeting]: 'export const greeting="Hello";\nforward("gh api example");',
    },
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain(greeting);
    },
  );
});

test("page comments can contain script examples", async () => {
  for (const markup of [
    "<!-- <script> old example </script> --><h1>Hello</h1>",
    "<div>🌲<!--\r\n<script src='old'></script>\r\n--><!-- <SCRIPT> --></div>",
  ])
    await fixture({ ...staticApp(""), [page]: markup }, (root) =>
      checkStatic(root),
    );
});

test("page comments preserve real script locations", async () => {
  await fixture(
    {
      ...staticApp(""),
      [page]: [
        '<script src="../scripts/greeting.ts"></script>',
        "<!--",
        "<script>old example</script>",
        "--><script is:inline>",
        'forward("gh api example");',
        "</script>",
      ].join("\r\n"),
      [greeting]: call,
    },
    async (root) => {
      const result = await checkStatic(
        root,
        "environment-dependency",
        "source-incomplete",
      );
      expect(result.findings[0]?.message).toContain("greeting.ts:1");
      expect(result.findings[1]?.message).toContain("at line 5");
      expect(result.findings[1]?.message).not.toContain("cannot locate");
    },
  );
});

test("page comments require complete HTML comment syntax", async () => {
  for (const markup of [
    "<!-- <script>old example</script>",
    "<!-- <script>old example</script> <!-- another comment -->",
    "<!-- <script>old example</script> --!>",
    '<div title="<!-- <script> -->"></div>',
    "<textarea><!-- <script> --></textarea>",
  ])
    await fixture({ ...staticApp(""), [page]: markup }, async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain("cannot locate");
    });
});

test("template comments have the same effect as ordinary comments", async () => {
  const note = "<!-- <script> old example </script> -->";
  for (const markup of [
    `<template>${note}<p>Hello</p></template><h1>Hello</h1>`,
    `<template id="card"><section><template>${note}</template></section></template>`,
  ])
    await fixture({ ...staticApp(""), [page]: markup }, (root) =>
      checkStatic(root),
    );
  for (const markup of [
    `<template>${note}`,
    `<template><p title="${note}"></p></template>`,
    "<template><!-- <script>old example</script></template>",
  ])
    await fixture({ ...staticApp(""), [page]: markup }, (root) =>
      checkStatic(root, "source-incomplete"),
    );
});

test("template content keeps script locations and relative imports", async () => {
  const start = "<template><template><!-- <script>old</script> -->";
  const end = "</template></template>";
  const script = '<script is:inline>\nforward("gh api example");\n</script>';
  for (const markup of [
    `${start}\n${script}${end}`,
    `${start}${end}\n${script}`,
  ])
    await fixture({ ...staticApp(""), [page]: markup }, async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain("at line 3");
      expect(result.findings[0]?.message).not.toContain("cannot locate");
    });
  await fixture(
    {
      ...staticApp(""),
      [page]: start + end + heading,
      [greeting]:
        'export const greeting = "Hello";\nforward("gh api example");',
    },
    async (root) => {
      const result = await checkStatic(root, "source-incomplete");
      expect(result.findings[0]?.message).toContain(
        "greeting.ts (cannot determine",
      );
      expect(result.findings[0]?.message).toContain("at line 2");
    },
  );
});

test("Astro leaves imports inside template content unprocessed", async () => {
  for (const [markup, reason] of [
    [heading, "unresolved inline import at line 3"],
    [
      '<script src="../scripts/greeting.ts"></script>',
      "cannot determine page script at line 1",
    ],
  ] as const)
    await fixture(
      {
        ...staticApp(""),
        [page]: `<template><section>${markup}</section></template>`,
        [greeting]: 'export const greeting = "Welcome";',
      },
      async (root) => {
        const result = await checkStatic(root, "source-incomplete");
        expect(result.findings[0]?.message).toContain(reason);
      },
    );
});

const stringified = (value: string) => `\${JSON.stringify(${value})}`;
const readyWith = (files: Files) =>
  fixture({ ...staticApp(""), ...files }, (root) => checkStatic(root));
const refusedWith = (files: Files, ...reasons: string[]) =>
  fixture({ ...staticApp(""), ...files }, async (root) => {
    const result = await checkStatic(root, "source-incomplete");
    const places = result.findings[0]?.places?.join("\n");
    for (const reason of reasons) expect(places).toContain(reason);
  });

test("a regular expression is known by its declared type or its imported constant", async () => {
  const main = "app/v1/main.ts";
  const patterns = "app/v1/patterns.ts";
  for (const source of [
    "const one = (pattern: RegExp, text: string) => pattern.exec(text);",
    "export function next(ids: string[], pattern: RegExp) {\n  for (const id of ids) pattern.exec(id);\n}",
    "const pattern: RegExp = choose();\npattern.exec(getText());",
  ])
    await readyWith({ [main]: source });
  for (const [exported, use] of [
    ["export const WORD = /ok/;", 'import { WORD } from "./patterns";'],
    [
      'export const OTHER = new RegExp("ok");',
      'import { OTHER as WORD } from "./patterns";',
    ],
  ] as const)
    await readyWith({
      [main]: `${use}\nWORD.exec(getText());`,
      [patterns]: exported,
    });
});

test("an exec of anything else stays an unknown program", async () => {
  const main = "app/v1/main.ts";
  const patterns = "app/v1/patterns.ts";
  const unknown = "main.ts (cannot determine the executable at line 2)";
  for (const source of [
    "function run(shell, tool) {\n  shell.exec(tool); }",
    "function run(shell: Shell, tool: string) {\n  shell.exec(tool); }",
    "function run<RegExp>(shell: RegExp, tool: string) {\n  shell.exec(tool); }",
    'import type { RegExp } from "./shell-types"; function run(shell: RegExp) {\n  shell.exec(getTool()); }',
    "const run = (shell: unknown) =>\n  (shell as RegExp).exec(getTool());",
  ])
    await refusedWith(
      {
        [main]: source,
        "app/v1/shell-types.ts": "export type RegExp = Shell;",
      },
      unknown,
    );
  for (const exported of [
    "export const WORD = openShell();",
    "export let WORD = /ok/;",
    "const WORD = /ok/;",
    "class RegExp { exec() {} }\nexport const WORD = new RegExp();",
  ])
    await refusedWith(
      {
        [main]: 'import { WORD } from "./patterns";\nWORD.exec(getTool());',
        [patterns]: exported,
      },
      unknown,
    );
  await refusedWith(
    {
      [main]: 'import { shell } from "shell-package";\nshell.exec(getTool());',
    },
    unknown,
  );
});

test("a page script kept in a constant is read where it is written", async () => {
  const theme = "app/v1/src/lib/theme.ts";
  const stored = `const KEY = "theme";\nexport const THEME = \`var t = localStorage.getItem(${stringified("KEY")});\`;`;
  const imported = '---\nimport { THEME } from "../lib/theme";\n---\n';
  for (const [files, markup] of [
    [{}, '---\nconst CODE = "document.title = 1";\n---\n'],
    [
      {},
      `---\nconst CODE = \`var here = ${stringified("Astro.url")};\`;\n---\n`,
    ],
    [{ [theme]: stored }, imported.replace("{ THEME }", "{ THEME as CODE }")],
  ] as const)
    for (const script of [
      "<script is:inline set:html={CODE} />",
      "<script is:inline set:html={CODE}/>",
      "<script set:html={CODE}></script>",
    ])
      await readyWith({ ...files, [page]: markup + script });
  // What follows a self-closing script is still read, at its own line.
  await refusedWith(
    {
      [theme]: stored,
      [page]: `${imported}<script is:inline set:html={THEME} />\n<script>\nforward("gh api example");\n</script>`,
    },
    "index.astro (cannot determine how GitHub sign-in is used at line 6)",
  );
  await fixture(
    {
      ...staticApp(""),
      [page]: `${imported}<script is:inline set:html={THEME} />\n<script>\n${call}</script>`,
      [theme]: stored,
    },
    async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      expect(result.findings[0]?.message).toContain("index.astro:6");
    },
  );
});

test("a page script whose text is not known, or runs an unknown program, is refused", async () => {
  const inline = "<script is:inline set:html={CODE} />";
  const script = "index.astro (cannot determine page script at line";
  for (const [frontmatter, markup] of [
    ["const { CODE } = Astro.props;", inline],
    ['let CODE = "";', inline],
    ["const CODE = build();", inline],
    ['const CODE = "var a = 1;" + build();', inline],
    [`const CODE = \`var a = \${build()};\`;`, inline],
    [
      `const JSON = tools; const CODE = \`var a = ${stringified("1")};\`;`,
      inline,
    ],
    [`const CODE = \`var a = '${stringified("tool")}';\`;`, inline],
    ['const CODE = "</script><script>run()";', inline],
    ['import { CODE } from "some-package";', inline],
    // The parameter hides the constant of the same name.
    ['const CODE = "";', `{codes.map((CODE) => ${inline})}`],
    [
      'const CODE = "";',
      "<script is:inline set:html={CODE} set:html={other} />",
    ],
    ['const CODE = "";', "<script is:inline set:html={CODE} {...rest} />"],
    ['const CODE = "";', "<script is:inline set:html={CODE + other} />"],
  ] as const)
    await refusedWith(
      { [page]: `---\n${frontmatter}\n---\n${markup}` },
      `${script} 4)`,
    );
  await refusedWith(
    {
      [page]: `---\nconst CODE = "";\n---\n${inline.replace(" />", ">run()</script>")}`,
    },
    "both set:html and script body at line 4",
  );
  for (const [code, reason] of [
    ["exec(getTool());", "cannot determine the executable at line 3"],
    [
      `exec(${stringified("tool")});`,
      "cannot determine the executable at line 3",
    ],
    ['import "./tools.js";', "unresolved inline import at line 3"],
    ["var a = ;", "cannot parse source at line 3"],
  ] as const)
    await refusedWith(
      { [page]: `---\nconst CODE = \`\n${code}\`;\n---\n${inline}` },
      `index.astro (${reason})`,
    );
  await fixture(
    {
      ...staticApp(""),
      [page]: `---\nconst CODE = \`\nexec("gh");\`;\n---\n${inline}`,
    },
    async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      expect(result.findings[0]?.message).toContain("index.astro:3");
    },
  );
});

test("a frontmatter fence inside a string or a comment does not end it", async () => {
  const example = "const code = `\n---\nimport A from 'a';\n---\n`;";
  for (const frontmatter of [
    example,
    `const nested = \`\${[\`\n---\n\`].join("")}\`;`,
    "/*\n---\n*/",
    `const quote = /\`/;\n${example}`,
  ])
    for (const eol of ["\n", "\r\n"]) {
      const text = `---\n${frontmatter}\n---\n<p>A \` in text</p>\n---\n`;
      await readyWith({ [page]: text.replaceAll("\n", eol) });
      const line = text.split("\n").length + 1;
      await refusedWith(
        {
          [page]:
            `${text}<script>\nforward("gh api example");\n</script>`.replaceAll(
              "\n",
              eol,
            ),
        },
        `index.astro (cannot determine how GitHub sign-in is used at line ${line})`,
      );
    }
  await refusedWith(
    { [page]: `---\n${example}\nexec(getTool());\n---\n<p>Hello</p>` },
    "index.astro (cannot determine the executable at line 7)",
  );
  await refusedWith(
    { [page]: "---\nconst code = `\n---\n<p>Hello</p>\n---\n" },
    "index.astro (cannot parse source at line",
  );
});

test("a page import by a name of the app's own tsconfig paths is followed", async () => {
  const config = "app/v1/tsconfig.json";
  const copy = "app/v1/kit/core/copy.ts";
  const markup =
    '<script>\nimport { copy } from "kit/core/copy";\ncopy();\n</script>';
  const paths = (value: Record<string, unknown>, rest = {}) =>
    `// The names of the kit.\n${JSON.stringify({ compilerOptions: { ...rest, paths: value } })}`;
  const plain = {
    [page]: markup,
    [copy]: "export function copy() {}",
    [config]: paths({ "kit/core/*": ["./kit/core/*"], "kit/*": ["./kit/*"] }),
  };
  await readyWith(plain);
  await readyWith({
    ...plain,
    [config]: paths({ "kit/core/copy": ["core/copy.ts"] }, { baseUrl: "kit" }),
  });
  await fixture(
    { ...staticApp(""), ...plain, "app/v1/scripts/copy.ts": call },
    (root) => checkStatic(root),
  );
  // A target outside the usual runtime directories is read because of it.
  await fixture(
    {
      ...staticApp(""),
      ...plain,
      [config]: paths({ "kit/core/*": ["./scripts/*"] }),
      "app/v1/scripts/copy.ts": call,
    },
    async (root) => {
      const result = await checkStatic(root, "environment-dependency");
      expect(result.findings[0]?.message).toContain("scripts/copy.ts:1");
    },
  );
  const unresolved = "index.astro (unresolved page import at line 2)";
  for (const value of [
    { "other/*": ["./kit/*"] },
    { "kit/core/*": ["./missing/*"] },
    { "kit/core/*": ["./kit/core/*", "./other/*"] },
    { "kit/core/*": ["./kit/core/*"], "kit/*": ["./other/*"] },
    { "kit/*": ["../../../kit/*"] },
    { "kit/*": ["/kit/*"] },
  ])
    await refusedWith({ ...plain, [config]: paths(value) }, unresolved);
  await refusedWith({ ...plain, [config]: "{" }, unresolved);
  await refusedWith({ [page]: markup, [copy]: plain[copy] }, unresolved);
});

test("every undecided place is in the JSON, and the text says how many there are", async () => {
  const lines = (count: number) =>
    staticApp("exec(getTool());\n".repeat(count));
  await fixture(lines(7), async (root) => {
    const result = await checkStatic(root, "source-incomplete");
    const finding = result.findings[0];
    expect(finding?.places).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map(
        (line) =>
          `app/v1/main.ts (cannot determine the executable at line ${line})`,
      ),
    );
    expect(finding?.message).toContain("at line 5), … (7 places");
    expect(finding?.message).toContain("--json");
    expect(finding?.message).not.toContain("line 6");
  });
  await fixture(lines(5), async (root) => {
    const finding = (await checkStatic(root, "source-incomplete")).findings[0];
    expect(finding?.places).toHaveLength(5);
    expect(finding?.message).toEndWith("at line 5).");
  });
});
