import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runModuleReadinessCommand } from "../src/modules/readiness-cli";
import { hostRuntimeRefusals } from "../src/modules/readiness-host";
import {
  defaultScaffoldVersions,
  type ModuleStack,
  planModuleScaffold,
} from "../src/modules/scaffold";
import { moduleTemplates } from "../src/modules/scaffold-templates";
import { carriedBun } from "../src/tools/environment-bun";
import { runChild } from "./fixtures/run-child";

// The application host's own refusals of an app's `lazurio.runtime`
// (HumanAndMachine-ai/Machines v0.12.298, apps-runtime.py `runtime()` and
// `static_writer()`), as `lazurio module readiness` reports them.

type Package = {
  scripts: Record<string, string>;
  lazurio: { runtime: Record<string, unknown> };
};

/** A Module as `lazurio module create` generates it, changed by `change`,
 * written and committed; its lockfile is a stand-in for `bun install`. */
async function generated(
  stack: ModuleStack,
  data: boolean,
  change: (pkg: Package) => void,
): Promise<string> {
  const plan = planModuleScaffold({
    owner: {
      kind: "organization",
      slug: "Acme",
      githubOrg: "AcmeHQ",
      teams: [],
    },
    slug: "probe",
    stack,
    data,
    pool: { start: 24_000, end: 24_099 },
    existingSlots: [],
    takenPorts: [],
    templates: moduleTemplates,
    versions: { bun: carriedBun, ...defaultScaffoldVersions },
  });
  // The real path: readiness reads a Module only at its real path, and the
  // temporary directory of macOS is behind a symlink (/var -> /private/var,
  // #1488, #1523).
  const dir = realpathSync(
    mkdtempSync(join(tmpdir(), "lazurio-readiness-host-")),
  );
  for (const file of plan.files) {
    mkdirSync(dirname(join(dir, file.path)), { recursive: true });
    writeFileSync(join(dir, file.path), file.content);
  }
  for (const lock of plan.generatedByInstall)
    if (lock.endsWith("bun.lock")) writeFileSync(join(dir, lock), "{}\n");
  const path = join(dir, data ? "app/v3/package.json" : "app/v1/package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8")) as Package;
  change(pkg);
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  const commit = await runChild(
    [
      "sh",
      "-c",
      "git init -q && git add -A && git -c user.email=t@example.com -c user.name=t commit -qm generated",
    ],
    { cwd: dir },
  );
  if (commit.exitCode !== 0) throw new Error(commit.stderr);
  return dir;
}

async function readiness(dir: string) {
  try {
    return JSON.parse(
      (await runModuleReadinessCommand(["module", "readiness", dir, "--json"]))
        .text,
    ) as { verdict: string; findings: { id: string; message: string }[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ids = (result: { findings: { id: string }[] }) =>
  result.findings.map((item) => item.id);

describe("the application host's refusals in lazurio module readiness", () => {
  test("a Module with records and only a development script, as release-probe was, is not-ready", async () => {
    // bun-service with data: `lazurio.runtime` names only `dev_script`.
    const result = await readiness(
      await generated("bun-service", true, () => {}),
    );
    expect(result.verdict).toBe("not-ready");
    expect(ids(result)).toContain("built-version-missing");
    expect(ids(result)).toContain("data-without-server");
  });

  test("the same Module with its own server the host accepts has no refusal of the host", async () => {
    const result = await readiness(
      await generated("bun-service", true, (pkg) => {
        pkg.scripts.start = "bun --no-env-file run src/server.ts";
        pkg.lazurio.runtime.start_script = "start";
      }),
    );
    expect(ids(result)).not.toContain("built-version-missing");
    expect(ids(result)).not.toContain("data-without-server");
    expect(ids(result)).not.toContain("host-refuses");
  });

  const broken: [string, (pkg: Package) => void, string][] = [
    [
      "a start script name the host does not accept",
      (pkg) => {
        pkg.scripts["start server"] = "bun run src/server.ts";
        pkg.lazurio.runtime.start_script = "start server";
      },
      "apps-application-runtime-invalid",
    ],
    [
      "an entrypoint over https",
      (pkg) => {
        const [entrypoint] = pkg.lazurio.runtime.listeners as {
          protocol: string;
        }[];
        if (entrypoint) entrypoint.protocol = "https";
      },
      "apps-application-listener-unsupported",
    ],
    [
      "a tcp health check of the entrypoint",
      (pkg) => {
        const [entrypoint] = pkg.lazurio.runtime.listeners as {
          health: Record<string, string>;
        }[];
        if (entrypoint) entrypoint.health = { kind: "tcp" };
      },
      "apps-application-listener-unsupported",
    ],
  ];
  for (const [name, change, code] of broken)
    test(`${name} is not-ready, as the host refuses it`, async () => {
      // vite-react with data: an own server, ready-for-live as generated.
      const result = await readiness(
        await generated("vite-react", true, change),
      );
      expect(result.verdict).toBe("not-ready");
      expect(
        result.findings.find((item) => item.id === "host-refuses")?.message,
      ).toContain(`(${code})`);
    });

  test("a generated Module of every stack with the job lazurio-readiness has no refusal of the host", async () => {
    for (const [stack, data] of [
      ["vite-react", false],
      ["vite-react", true],
      ["astro", false],
      ["astro-starlight", false],
    ] as const) {
      const result = await readiness(await generated(stack, data, () => {}));
      expect(result.verdict, `${stack} ${data}`).toBe("ready-for-live");
    }
  });
});

describe("hostRuntimeRefusals, rule by rule", () => {
  const server = (runtime: Record<string, unknown> = {}) => ({
    scripts: { start: "bun run src/server.ts", build: "vite build" },
    lazurio: {
      runtime: {
        schema_version: "lazurio.runtime.v1",
        start_script: "start",
        listeners: [
          {
            id: "app",
            role: "entrypoint",
            lease: "main",
            protocol: "http",
            health: { kind: "http", path: "/healthz" },
          },
        ],
        ...runtime,
      },
    },
  });
  const codes = (pkg: Record<string, unknown>, generation = "V1") =>
    hostRuntimeRefusals(pkg, generation).map((item) => item.code);

  test("accepts an own server and a static build the host serves", () => {
    expect(codes(server())).toEqual([]);
    expect(
      codes(
        server({
          start_script: undefined,
          build_script: "build",
          build_output: "dist",
          static_fallback: "spa",
        }),
      ),
    ).toEqual([]);
  });

  const refused: [string, Record<string, unknown>, string, string?][] = [
    ["no runtime", { lazurio: {} }, "apps-application-runtime-invalid"],
    [
      "a static build without build_script",
      server({ start_script: undefined, build_output: "dist" }),
      "apps-application-static-invalid",
    ],
    [
      "a static build without build_output",
      server({ start_script: undefined, build_script: "build" }),
      "apps-application-static-invalid",
    ],
    [
      "a static fallback the host does not serve",
      server({
        start_script: undefined,
        build_script: "build",
        build_output: "dist",
        static_fallback: "index",
      }),
      "apps-application-static-invalid",
    ],
    [
      "a static build with secrets",
      server({
        start_script: undefined,
        build_script: "build",
        build_output: "dist",
        secrets: ["API_KEY"],
      }),
      "apps-application-static-invalid",
    ],
    [
      "a static build with records, which would write",
      server({
        start_script: undefined,
        build_script: "build",
        build_output: "dist",
      }),
      "apps-application-static-writer",
      "V3",
    ],
    [
      "a server with a static fallback",
      server({ static_fallback: "spa" }),
      "apps-application-runtime-invalid",
    ],
    [
      "a start script that is not in scripts",
      server({ start_script: "serve" }),
      "apps-application-runtime-invalid",
    ],
    [
      "a build script that is not in scripts",
      server({ build_script: "compile", build_output: "dist" }),
      "apps-application-runtime-invalid",
    ],
    [
      "an output outside the package",
      server({ build_script: "build", build_output: "../dist" }),
      "apps-application-runtime-invalid",
    ],
    [
      "an output without a build",
      server({ build_output: "dist" }),
      "apps-application-runtime-invalid",
    ],
    [
      "a second listener",
      server({
        listeners: [
          ...(server().lazurio.runtime.listeners as unknown[]),
          {
            id: "aux",
            role: "auxiliary",
            lease: "aux",
            protocol: "http",
            health: { kind: "http", path: "/h" },
          },
        ],
      }),
      "apps-application-listener-unsupported",
    ],
    [
      "a health path with a space",
      server({
        listeners: [
          {
            id: "app",
            role: "entrypoint",
            lease: "main",
            protocol: "http",
            health: { kind: "http", path: "/health z" },
          },
        ],
      }),
      "apps-application-listener-unsupported",
    ],
    [
      "a secret name the host does not accept",
      server({ secrets: ["api-key"] }),
      "apps-application-runtime-invalid",
    ],
  ];
  for (const [name, pkg, code, generation] of refused)
    test(`refuses ${name}`, () => {
      expect(codes(pkg, generation)).toContain(code);
    });
});
