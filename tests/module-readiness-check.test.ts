import { describe, expect, test } from "bun:test";
import {
  chmodSync,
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
import {
  defaultScaffoldVersions,
  type ModuleScaffoldPlan,
  type ModuleStack,
  moduleScaffoldStacks,
  planModuleScaffold,
  scaffoldReadinessJob,
  scaffoldReadinessLazurio,
  scaffoldReadinessStacks,
} from "../src/modules/scaffold";
import { moduleTemplates } from "../src/modules/scaffold-templates";
import { carriedBun } from "../src/tools/environment-bun";
import { runChild } from "./fixtures/run-child";

// The check run `lazurio-readiness` the application host requires on the
// commit of main it deploys (HumanAndMachine-ai/Machines APPS_READINESS_CHECK,
// docs/module-readiness.md "The check run lazurio-readiness").

type Step = { name?: string; run?: string; uses?: string };
type Workflow = {
  on: Record<string, unknown>;
  jobs: Record<string, { name?: string; steps: Step[] }>;
};

function plan(stack: ModuleStack, data = false): ModuleScaffoldPlan {
  return planModuleScaffold({
    owner: {
      kind: "organization",
      slug: "Acme",
      githubOrg: "AcmeHQ",
      teams: [],
    },
    slug: "portal",
    stack,
    data,
    pool: { start: 24_000, end: 24_099 },
    existingSlots: [],
    takenPorts: [],
    templates: moduleTemplates,
    versions: { bun: carriedBun, ...defaultScaffoldVersions },
  });
}

function checkYml(stack: ModuleStack, data = false): string | null {
  return (
    plan(stack, data).files.find(
      (entry) => entry.path === ".github/workflows/check.yml",
    )?.content ?? null
  );
}

function workflow(stack: ModuleStack, data = false): Workflow | null {
  const text = checkYml(stack, data);
  return text === null ? null : (Bun.YAML.parse(text) as Workflow);
}

/** The generated Module written and committed, as `lazurio module create`
 * leaves it: its lockfile is what `bun install` writes, here a stand-in. */
async function generated(
  stack: ModuleStack,
  data: boolean,
  change: (manifest: Record<string, unknown>) => void = () => {},
): Promise<string> {
  // The real path: `module readiness` never reads a Module through a
  // symlink (F23), and the temporary directory is reached through one on
  // macOS (/var -> /private/var).
  const dir = realpathSync(
    mkdtempSync(join(tmpdir(), "lazurio-readiness-module-")),
  );
  const result = plan(stack, data);
  for (const file of result.files) {
    mkdirSync(dirname(join(dir, file.path)), { recursive: true });
    writeFileSync(join(dir, file.path), file.content);
  }
  for (const lock of result.generatedByInstall)
    if (lock.endsWith("bun.lock")) writeFileSync(join(dir, lock), "{}\n");
  const manifest = JSON.parse(
    readFileSync(join(dir, "lazurio.module.json"), "utf8"),
  );
  change(manifest);
  writeFileSync(
    join(dir, "lazurio.module.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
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

async function readinessOf(dir: string): Promise<string> {
  return (
    await runModuleReadinessCommand(["module", "readiness", dir, "--json"])
  ).text;
}

// Every stack and data variant a Module is generated in.
const variants: [ModuleStack, boolean][] = moduleScaffoldStacks.flatMap(
  (stack) =>
    [false, true].flatMap((data): [ModuleStack, boolean][] => {
      try {
        plan(stack, data);
        return [[stack, data]];
      } catch {
        return [];
      }
    }),
);
const label = (stack: ModuleStack, data: boolean) =>
  `${stack}${data ? " --data" : ""}`;

describe("the check run lazurio-readiness in a new Module's CI", () => {
  test("exactly the generated Modules that are ready-for-live have it, under that name", async () => {
    expect(variants.length).toBeGreaterThan(6);
    for (const [stack, data] of variants) {
      const yml = checkYml(stack, data);
      if (yml === null) continue;
      const dir = await generated(stack, data);
      try {
        const verdict = JSON.parse(await readinessOf(dir)).verdict;
        const job = (Bun.YAML.parse(yml) as Workflow).jobs["lazurio-readiness"];
        expect(
          scaffoldReadinessStacks.includes(label(stack, data)),
          `${label(stack, data)} is ${verdict}`,
        ).toBe(verdict === "ready-for-live");
        if (verdict === "ready-for-live") {
          expect(job?.name, label(stack, data)).toBe("lazurio-readiness");
          expect(yml.endsWith(`\n${scaffoldReadinessJob()}`)).toBe(true);
        } else expect(job, label(stack, data)).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test("it runs only the pinned release, checked against its SHA-256", () => {
    const download = workflow("vite-react")?.jobs[
      "lazurio-readiness"
    ]?.steps.find((step) => step.run?.includes("curl"))?.run;
    expect(download).toContain(
      `https://github.com/Lazurio/LazurioPlatform/releases/download/v${scaffoldReadinessLazurio.version}/lazurio-linux-x64`,
    );
    expect(download).toContain(
      `echo "${scaffoldReadinessLazurio.linuxX64Sha256}  $RUNNER_TEMP/lazurio" | sha256sum -c -`,
    );
    expect(scaffoldReadinessLazurio.linuxX64Sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test("docs/module-readiness.md shows the same job for an existing Module", () => {
    const job = scaffoldReadinessJob();
    expect(job.startsWith("  # The check run the application host")).toBe(true);
    expect(job).toContain("  lazurio-readiness:\n");
    const docs = readFileSync(
      join(import.meta.dir, "..", "docs/module-readiness.md"),
      "utf8",
    );
    const section = docs.slice(
      docs.indexOf("## The check run `lazurio-readiness`"),
    );
    const block = section.slice(
      section.indexOf("```yaml\n") + "```yaml\n".length,
      section.indexOf("```\n\n"),
    );
    expect(block).toBe(job);
    expect(section).toContain(
      `Lazurio ${scaffoldReadinessLazurio.version} here`,
    );
  });

  test("it runs on pushes to main and on pull requests", () => {
    const on = workflow("vite-react")?.on;
    expect(on?.push).toEqual({ branches: ["main"] });
    expect(on).toHaveProperty("pull_request");
  });

  // The readiness step of the generated workflow, run as GitHub Actions runs
  // it (`bash -e`), with a stand-in `lazurio` that prints the given output.
  const script = workflow("vite-react")?.jobs["lazurio-readiness"]?.steps.find(
    (step) => step.name === "Readiness",
  )?.run as string;

  async function run(event: "push" | "pull_request", output: string | null) {
    const dir = mkdtempSync(join(tmpdir(), "lazurio-readiness-"));
    try {
      const stub = join(dir, "lazurio");
      writeFileSync(join(dir, "output.json"), output ?? "");
      writeFileSync(
        stub,
        output === null
          ? "#!/bin/sh\necho 'boom' >&2\nexit 2\n"
          : `#!/bin/sh\ncat "${join(dir, "output.json")}"\n[ "$(jq -r .verdict "${join(dir, "output.json")}")" = not-ready ] && exit 1\nexit 0\n`,
      );
      chmodSync(stub, 0o755);
      const summary = join(dir, "summary.md");
      writeFileSync(summary, "");
      const result = await runChild(["bash", "-e", "-c", script], {
        env: {
          PATH: process.env.PATH,
          RUNNER_TEMP: dir,
          GITHUB_WORKSPACE: dir,
          GITHUB_EVENT_NAME: event,
          GITHUB_STEP_SUMMARY: summary,
        },
      });
      return {
        code: result.exitCode,
        out: result.stdout,
        summary: readFileSync(summary, "utf8"),
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const readiness = (verdict: string) =>
    JSON.stringify({
      schema_version: "lazurio.module-readiness.v1",
      module: "portal",
      app: "app/v1/package.json",
      generation: "V1",
      verdict,
      findings:
        verdict === "ready-for-live"
          ? []
          : [{ id: "ci-missing", level: "live", message: "No CI." }],
      hostConditions: [{ id: "static-app", detail: "A static build." }],
    });

  const cases: [string, "push" | "pull_request", number][] = [
    ["ready-for-live", "push", 0],
    ["ready-for-live", "pull_request", 0],
    ["ready-for-trial", "push", 1],
    ["ready-for-trial", "pull_request", 0],
    ["not-ready", "push", 1],
    ["not-ready", "pull_request", 1],
  ];
  for (const [verdict, event, code] of cases)
    test(`${verdict} on ${event} ends ${code === 0 ? "success" : "failure"}`, async () => {
      const result = await run(event, readiness(verdict));
      expect(result.code).toBe(code);
      expect(result.summary).toContain(`Verdict: ${verdict}`);
      expect(result.summary).toContain("- host static-app: A static build.");
    });

  test("a Module without an app passes on main and on a pull request", async () => {
    const dir = await generated("none", false);
    try {
      const output = await readinessOf(dir);
      expect(JSON.parse(output)).toMatchObject({
        verdict: "no-application",
        generation: "V0",
      });
      for (const event of ["push", "pull_request"] as const) {
        const result = await run(event, output);
        expect(result.code, event).toBe(0);
        expect(result.out).toContain(
          "No app: nothing for the application host",
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('an app marked "application": false fails closed on main, since the host still lists a nonempty apps', async () => {
    const dir = await generated("vite-react", false, (manifest) => {
      manifest.application = false;
    });
    try {
      const output = await readinessOf(dir);
      expect(JSON.parse(output)).toMatchObject({
        verdict: "no-application",
        generation: "V1",
      });
      const main = await run("push", output);
      expect(main.code).toBe(1);
      expect(main.out).toContain('marked "application": false');
      expect((await run("pull_request", output)).code).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a run without a verdict fails on main and on a pull request", async () => {
    for (const event of ["push", "pull_request"] as const) {
      const result = await run(event, null);
      expect(result.code).toBe(1);
      expect(result.out).toContain("gave no verdict (exit 2)");
    }
  });
});
