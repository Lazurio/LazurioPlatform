import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultScaffoldVersions,
  type ModuleStack,
  moduleScaffoldStacks,
  planModuleScaffold,
  scaffoldBunVersion,
  scaffoldReadinessLazurio,
} from "../src/modules/scaffold";
import { moduleTemplates } from "../src/modules/scaffold-templates";

// The check run `lazurio-readiness` the application host requires on the
// commit of main it deploys (HumanAndMachine-ai/Machines APPS_READINESS_CHECK,
// docs/module-readiness.md "The check run lazurio-readiness").

type Step = { name?: string; run?: string; uses?: string };
type Workflow = {
  on: Record<string, unknown>;
  jobs: Record<string, { name?: string; steps: Step[] }>;
};

function workflow(stack: ModuleStack, data = false): Workflow | null {
  const plan = planModuleScaffold({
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
    versions: { bun: scaffoldBunVersion, ...defaultScaffoldVersions },
  });
  const file = plan.files.find(
    (entry) => entry.path === ".github/workflows/check.yml",
  );
  return file ? (Bun.YAML.parse(file.content) as Workflow) : null;
}

const withCi = moduleScaffoldStacks.filter((stack) => workflow(stack) !== null);

describe("the check run lazurio-readiness in a new Module's CI", () => {
  test("every stack with CI has it, under exactly that name", () => {
    expect(withCi.length).toBeGreaterThan(0);
    expect(withCi).toContain("python-uv");
    for (const stack of withCi)
      for (const data of stack === "python-uv" ? [false] : [false, true]) {
        const job = workflow(stack, data)?.jobs["lazurio-readiness"];
        expect(job?.name, stack).toBe("lazurio-readiness");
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

  test("docs/module-readiness.md shows the same job for an existing Module, and both templates have it", () => {
    const pin = (text: string) =>
      text
        .replaceAll("{{lazurio_version}}", scaffoldReadinessLazurio.version)
        .replaceAll(
          "{{lazurio_linux_x64_sha256}}",
          scaffoldReadinessLazurio.linuxX64Sha256,
        );
    const jobOf = (template: string) => {
      const text = readFileSync(join(import.meta.dir, "..", template), "utf8");
      return pin(
        text.slice(text.indexOf("  # The check run the application host")),
      );
    };
    const bun = jobOf(
      "src/modules/templates/_bun/dot-github/workflows/check.yml.tmpl",
    );
    expect(bun).toContain("  lazurio-readiness:\n");
    expect(
      jobOf(
        "src/modules/templates/python-uv/dot-github/workflows/check.yml.tmpl",
      ),
    ).toBe(bun);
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
    expect(block).toBe(bun);
    expect(section).toContain(
      `Lazurio ${scaffoldReadinessLazurio.version} here`,
    );
  });

  test("it runs on pushes to main and on pull requests", () => {
    const on = workflow("vite-react")?.on;
    expect(on?.push).toEqual({ branches: ["main"] });
    expect(on).toHaveProperty("pull_request");
  });

  // The readiness step, run with a stand-in `lazurio` that prints a verdict.
  const script = workflow("vite-react")?.jobs["lazurio-readiness"]?.steps.find(
    (step) => step.name === "Readiness",
  )?.run as string;

  function run(event: "push" | "pull_request", output: string | null) {
    const dir = mkdtempSync(join(tmpdir(), "lazurio-readiness-"));
    try {
      const stub = join(dir, "lazurio");
      writeFileSync(
        stub,
        output === null
          ? "#!/bin/sh\necho 'boom' >&2\nexit 2\n"
          : `#!/bin/sh\ncat <<'JSON'\n${output}\nJSON\n[ "$(echo '${output}' | jq -r .verdict)" = not-ready ] && exit 1\nexit 0\n`,
      );
      chmodSync(stub, 0o755);
      const summary = join(dir, "summary.md");
      writeFileSync(summary, "");
      const result = spawnSync("bash", ["-e", "-c", script], {
        env: {
          PATH: process.env.PATH,
          RUNNER_TEMP: dir,
          GITHUB_WORKSPACE: dir,
          GITHUB_EVENT_NAME: event,
          GITHUB_STEP_SUMMARY: summary,
        },
        encoding: "utf8",
      });
      return {
        code: result.status,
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
        verdict === "ready-for-live" || verdict === "no-application"
          ? []
          : [{ id: "ci-missing", level: "live", message: "No CI." }],
      hostConditions: [{ id: "static-app", detail: "A static build." }],
    });

  const cases: [string, "push" | "pull_request", number][] = [
    ["ready-for-live", "push", 0],
    ["ready-for-live", "pull_request", 0],
    ["no-application", "push", 0],
    ["ready-for-trial", "push", 1],
    ["ready-for-trial", "pull_request", 0],
    ["not-ready", "push", 1],
    ["not-ready", "pull_request", 1],
  ];
  for (const [verdict, event, code] of cases)
    test(`${verdict} on ${event} ends ${code === 0 ? "success" : "failure"}`, () => {
      const result = run(event, readiness(verdict));
      expect(result.code).toBe(code);
      expect(result.summary).toContain(`Verdict: ${verdict}`);
      expect(result.summary).toContain("- host static-app: A static build.");
    });

  test("a run without a verdict fails on main and on a pull request", () => {
    for (const event of ["push", "pull_request"] as const) {
      const result = run(event, null);
      expect(result.code).toBe(1);
      expect(result.out).toContain("gave no verdict (exit 2)");
    }
  });
});
