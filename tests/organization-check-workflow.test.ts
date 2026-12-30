import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// The check step of .github/workflows/organization-check.yml, run as GitHub
// runs it (`bash -e`), with a `lazurio` that gives a prepared answer: what
// becomes an annotation, what fails, and that text of the caller's files
// never becomes a workflow command of its own.

type Workflow = {
  jobs: {
    check: {
      env: Record<string, string>;
      steps: { name?: string; run?: string }[];
    };
  };
};
const workflow = Bun.YAML.parse(
  await readFile(
    join(import.meta.dir, "../.github/workflows/organization-check.yml"),
    "utf8",
  ),
) as Workflow;
const { env: jobEnv, steps } = workflow.jobs.check;
const script = steps.find(
  (step) => step.name === "Check the Organization root",
)?.run;

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function run(
  answer: string,
  status = 0,
  { kind = "organization", repository = "1" } = {},
) {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "organization-check-workflow-")),
  );
  directories.push(directory);
  const bin = join(directory, "bin");
  const root = join(directory, "root");
  await mkdir(bin);
  await mkdir(root);
  await writeFile(join(directory, "answer"), answer);
  await writeFile(join(directory, "step.sh"), script ?? "exit 99");
  await writeFile(
    join(bin, "lazurio"),
    `#!/bin/sh\n[ "$*" = "organization check . --json" ] || exit 98\ncat '${directory}/answer'\nexit ${status}\n`,
    { mode: 0o700 },
  );
  await writeFile(
    join(root, "lazurio.organization.json"),
    JSON.stringify({ kind }),
  );
  const summary = join(directory, "summary");
  await writeFile(summary, "");
  const child = await runChild(["bash", "-e", join(directory, "step.sh")], {
    cwd: root,
    env: {
      ...jobEnv,
      PATH: `${bin}:${process.env.PATH}`,
      RUNNER_TEMP: directory,
      GITHUB_STEP_SUMMARY: summary,
      REPOSITORY_ID: repository,
    },
  });
  return {
    code: child.exitCode,
    lines: child.stdout.split("\n").filter((line) => line !== ""),
    summary: await readFile(summary, "utf8"),
  };
}

const answer = (...findings: unknown[]) =>
  `${JSON.stringify({ kind: "organization-check", findings })}\n`;
const warning = {
  severity: "warning",
  code: "agents_guide_large",
  path: "AGENTS.md",
  message: "The file has 8001 bytes.",
  bytes: 8001,
};

test("a clean root passes silently and a warning is annotated without failing", async () => {
  const clean = await run(answer());
  expect(clean.code).toBe(0);
  expect(clean.lines).toEqual([]);
  expect(clean.summary).toContain("no findings");
  const warned = await run(answer(warning));
  expect(warned.code).toBe(0);
  expect(warned.lines).toEqual([
    "::warning file=AGENTS.md,line=1,title=agents_guide_large::The file has 8001 bytes.",
  ]);
});

test("every finding is annotated with its place and listed in the summary, and an error fails", async () => {
  const errors = Array.from({ length: 12 }, (_, index) => ({
    severity: "error",
    code: "gen3_slot_path",
    path: "modules.manifest.json",
    pointer: `/module_slots/${index}/path`,
    message: "GEN3 folder.",
  }));
  const failed = await run(answer(...errors, warning), 1);
  expect(failed.code).toBe(1);
  expect(failed.lines).toHaveLength(13);
  expect(failed.lines[11]).toBe(
    "::error file=modules.manifest.json,line=1,title=gen3_slot_path::/module_slots/11/path: GEN3 folder.",
  );
  expect(failed.summary).toContain(
    "| error | gen3_slot_path | modules.manifest.json#/module_slots/11/path | GEN3 folder. |",
  );
});

test("a finding about the root itself names no file", async () => {
  const root = await run(
    answer({ ...warning, severity: "error", code: "x", path: "." }),
    1,
  );
  expect(root.lines).toEqual(["::error title=x::The file has 8001 bytes."]);
});

test("text of the caller's files is data: no second command, property or table row", async () => {
  const hostile = await run(
    answer({
      severity: "error",
      code: "skill_name_missing",
      path: ".agents/skills/a,title=x::b\n::warning::c/SKILL.md",
      message: "50%\n::add-mask::x | <b>",
    }),
    1,
  );
  expect(hostile.lines).toEqual([
    "::error file=.agents/skills/a%2Ctitle=x%3A%3Ab%0A%3A%3Awarning%3A%3Ac/SKILL.md,line=1,title=skill_name_missing::50%25%0A::add-mask::x | <b>",
  ]);
  expect(hostile.summary.trimEnd().split("\n")).toHaveLength(3);
  expect(hostile.summary).toContain("&#124; &lt;b>");
});

test("an answer without findings fails: a GEN3 root, an older release, no answer at all", async () => {
  for (const [text, status] of [
    [`${JSON.stringify({ kind: "organization-check", issues: [] })}\n`, 0],
    ["", 2],
    ["not JSON", 0],
    [answer({ severity: "note", code: "x", path: ".", message: "" }), 0],
  ] as const) {
    const refused = await run(text, status);
    expect(refused.code).toBe(1);
    expect(refused.lines).toHaveLength(1);
    expect(refused.lines[0]).toStartWith(
      "::error title=organization_check_no_findings::",
    );
  }
});

test("only the template repository holds a template, and it holds nothing else", async () => {
  const template = jobEnv.TEMPLATE_REPOSITORY_ID;
  for (const [kind, repository, code] of [
    ["organization", "1", 0],
    ["template", template, 0],
    ["template", "1", 1],
    ["organization", template, 1],
  ] as const) {
    const answered = await run(answer(), 0, { kind, repository });
    expect(answered.code, `${kind} in ${repository}`).toBe(code);
    expect(answered.lines.length).toBe(code);
  }
});
