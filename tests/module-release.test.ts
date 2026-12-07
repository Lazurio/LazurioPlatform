import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checksOf,
  createModuleRelease,
  declarationsIn,
  deploymentRepositoryOf,
  firstParentLineOf,
  moveRefusalOf,
  overlayPathsOf,
  releaseDeclarationOf,
} from "../src/launchpad/module-release";
import {
  releaseChanges,
  releaseRequestUrl,
} from "../src/launchpad/release-dialog";
import type { ToolRunner } from "../src/tools/status";

// Release from Apps, the first step (decision 0249 point 7): the item shows
// only where the person's `gh` reads, in the Organization's Deployment Repo,
// a declaration that follows a release branch; a release moves that branch
// forward to a green commit of `main`'s first-parent line, under the
// person's account, only while it still stands where the dialog showed it.

const posixTest = test.skipIf(process.platform === "win32");

const hash = (n: number) => n.toString(16).padStart(40, "0");
const R0 = hash(0xa0);
const M1 = hash(0xb1);
const M2 = hash(0xb2);
const SIDE = hash(0xc1);
const M3 = hash(0xb3);

const manifest = {
  module_slots: [
    {
      path: "infra",
      slug: "infra",
      git: { url: "git@github.com:Example-Org/infra.git", branch: "main" },
    },
  ],
};

const overlay = (branch: string, module = "Example-Org/release-probe") => ({
  workspace_fleet: {
    guests: [
      {
        applications: [
          { slug: "deals", module: "Example-Org/deals" },
          {
            slug: "release-probe",
            module,
            release: { mode: "on-merge", branch, required_checks: ["check"] },
            data: {
              repository: "Example-Org/release-probe-data",
              writer: true,
            },
          },
        ],
      },
    ],
  },
});

const commit = (sha: string, title: string, parents: string[]) => ({
  sha,
  parents: parents.map((parent) => ({ sha: parent })),
  commit: {
    message: `${title}\n\nBody.`,
    committer: { date: "2026-12-06T14:12:34Z" },
  },
});

// main: R0 ← M1 ← M2 (merge of SIDE) ← M3; release stands at R0.
const compare = (base = R0) => ({
  status: "ahead",
  total_commits: 4,
  base_commit: commit(base, "Base", []),
  commits: [
    commit(M1, "First on main", [R0]),
    commit(SIDE, "Inside a pull request", [M1]),
    commit(M2, "Merge pull request #2", [M1, SIDE]),
    commit(M3, "Third on main", [M2]),
  ],
});

const runs = (
  ...list: { name: string; status?: string; conclusion?: string | null }[]
) => ({
  total_count: list.length,
  check_runs: list.map((run) => ({
    status: "completed",
    conclusion: "success",
    html_url: `https://github.com/Example-Org/release-probe/runs/${run.name}`,
    ...run,
  })),
});

test("the Deployment Repo is the `infra` slot on the Organization's own login", () => {
  expect(deploymentRepositoryOf(manifest, "example-org")).toEqual({
    owner: "Example-Org",
    name: "infra",
  });
  expect(deploymentRepositoryOf(manifest, "Other-Org")).toBeNull();
  expect(
    deploymentRepositoryOf(
      { module_slots: [...manifest.module_slots, ...manifest.module_slots] },
      "Example-Org",
    ),
  ).toBeNull();
  expect(deploymentRepositoryOf({}, "Example-Org")).toBeNull();
  expect(deploymentRepositoryOf(undefined, "Example-Org")).toBeNull();
});

test("only the owner overlays of a full tree", () => {
  const tree = {
    tree: [
      { path: "machines/host-01/owner-overlay.json", type: "blob" },
      { path: "machines/host-01/plan.json", type: "blob" },
      { path: "machines/host-02/owner-overlay.json", type: "tree" },
      { path: "access/github-access.plan.json", type: "blob" },
    ],
  };
  expect(overlayPathsOf(JSON.stringify(tree))).toEqual([
    "machines/host-01/owner-overlay.json",
  ]);
  expect(
    overlayPathsOf(JSON.stringify({ ...tree, truncated: true })),
  ).toBeNull();
  expect(overlayPathsOf("not json")).toBeNull();
});

test("a declaration follows a release branch only when it is one, agreed and not main", () => {
  const repository = { owner: "Example-Org", name: "release-probe" };
  const found = declarationsIn(overlay("release"), repository);
  expect(found).toEqual([
    { branch: "release", requiredChecks: ["check"], writer: true },
  ]);
  expect(releaseDeclarationOf(found)).toEqual({
    branch: "release",
    requiredChecks: ["check"],
    writer: true,
  });
  expect(
    declarationsIn(overlay("release"), { ...repository, name: "deals" }),
  ).toEqual([]);
  expect(
    releaseDeclarationOf(declarationsIn(overlay("main"), repository)),
  ).toBeNull();
  expect(
    releaseDeclarationOf([
      ...declarationsIn(overlay("release"), repository),
      ...declarationsIn(overlay("release-2"), repository),
    ]),
  ).toBeNull();
  expect(
    releaseDeclarationOf(declarationsIn(overlay("feature/x"), repository)),
  ).toBeNull();
  expect(releaseDeclarationOf([])).toBeNull();
});

test("check runs by the application host trigger's own rule", () => {
  const check = (answer: unknown, required = ["check"]) =>
    checksOf(JSON.stringify(answer), required).state;
  expect(check(runs({ name: "check" }))).toBe("green");
  expect(
    check(runs({ name: "check" }, { name: "lint", conclusion: "skipped" })),
  ).toBe("green");
  expect(check(runs({ name: "check", conclusion: "cancelled" }))).toBe(
    "failed",
  );
  expect(check(runs({ name: "check", conclusion: "neutral" }))).toBe("failed");
  expect(
    check(runs({ name: "check", status: "in_progress", conclusion: null })),
  ).toBe("pending");
  expect(check(runs({ name: "lint" }))).toBe("pending");
  expect(
    check({ total_count: 101, check_runs: runs({ name: "check" }).check_runs }),
  ).toBe("pending");
  expect(checksOf(null, ["check"]).state).toBe("pending");
  expect(checksOf(JSON.stringify(runs({ name: "check" })), ["check"]).url).toBe(
    "https://github.com/Example-Org/release-probe/runs/check",
  );
});

test("the line of main above the release branch, along first parents", () => {
  const line = firstParentLineOf(JSON.stringify(compare()));
  expect(line?.kind).toBe("ahead");
  expect(
    line?.kind === "ahead" ? line.commits.map((c) => c.sha) : null,
  ).toEqual([M3, M2, M1]);
  expect(line?.base?.sha).toBe(R0);
  expect(
    firstParentLineOf(
      JSON.stringify({ status: "identical", base_commit: commit(R0, "B", []) }),
    )?.kind,
  ).toBe("identical");
  expect(
    firstParentLineOf(
      JSON.stringify({ status: "diverged", base_commit: commit(R0, "B", []) }),
    )?.kind,
  ).toBe("diverged");
  // A partial answer (more than GitHub lists) is not walked.
  expect(
    firstParentLineOf(JSON.stringify({ ...compare(), total_commits: 300 })),
  ).toBeNull();
});

test("GitHub's refusal of a move, explained", () => {
  expect(moveRefusalOf("gh: Update is not a fast forward (HTTP 422)")).toBe(
    "moved",
  );
  expect(
    moveRefusalOf(
      "gh: Repository rule violations found\n\nCannot update this protected ref. (HTTP 422)",
    ),
  ).toBe("refused");
  expect(moveRefusalOf("gh: Resource not accessible (HTTP 403)")).toBe(
    "refused",
  );
  expect(moveRefusalOf("gh: Bad gateway (HTTP 502)")).toBe("failed");
});

test("the changes a release brings and the request's address", () => {
  const candidates = [M3, M2, M1].map((sha) => ({
    sha,
    title: sha.slice(-2),
    date: null,
    checks: "green" as const,
    checksUrl: null,
  }));
  expect(releaseChanges(candidates, M2).map((c) => c.sha)).toEqual([M1, M2]);
  expect(releaseChanges(candidates, "nope")).toEqual([]);
  const url = new URL(
    releaseRequestUrl("Example-Org/release-probe", "Title", "Line\nTwo & more"),
  );
  expect(url.origin + url.pathname).toBe(
    "https://github.com/Example-Org/release-probe/issues/new",
  );
  expect(url.searchParams.get("body")).toBe("Line\nTwo & more");
});

type Answer = Awaited<ReturnType<ToolRunner>>;
const ok = (value: unknown): Answer => ({
  exitCode: 0,
  stdout: JSON.stringify(value),
  stderr: "",
});

async function withGitHub(
  state: {
    branch: string;
    releaseAt: string;
    checks: Record<string, unknown>;
    patch?: Answer;
  },
  run: (
    release: ReturnType<typeof createModuleRelease>,
    calls: string[][],
  ) => Promise<void>,
) {
  const home = await mkdtemp(join(tmpdir(), "module-release-"));
  try {
    await mkdir(join(home, "bin"));
    await writeFile(join(home, "bin", "gh"), "#!/bin/sh\nexit 1\n", {
      mode: 0o755,
    });
    const calls: string[][] = [];
    const answer = (args: string[]): Answer => {
      const path = args[0] === "--method" ? (args[2] ?? "") : (args[0] ?? "");
      if (path === "repos/Example-Org/infra/git/ref/heads/main")
        return ok({ object: { sha: hash(0xf1) } });
      if (path.startsWith("repos/Example-Org/infra/git/trees/"))
        return ok({
          tree: [{ path: "machines/host-01/owner-overlay.json", type: "blob" }],
        });
      if (path.startsWith("repos/Example-Org/infra/contents/"))
        return ok({
          encoding: "base64",
          content: Buffer.from(JSON.stringify(overlay(state.branch))).toString(
            "base64",
          ),
        });
      if (
        path ===
        `repos/Example-Org/release-probe/compare/${state.branch}...main`
      )
        return ok(compare(state.releaseAt));
      const checks = /commits\/([0-9a-f]{40})\/check-runs/.exec(path);
      if (checks?.[1] !== undefined)
        return ok(state.checks[checks[1]] ?? runs({ name: "check" }));
      if (args[0] === "--method")
        return state.patch ?? ok({ object: { sha: args[4]?.slice(4) } });
      return { exitCode: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)" };
    };
    const release = createModuleRelease({
      path: join(home, "bin"),
      home,
      platform: process.platform,
      run: async (command) => {
        const args = [...command.slice(2)];
        calls.push(args);
        return answer(args);
      },
    });
    await run(release, calls);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

const input = (
  maintain: boolean,
  preset:
    | "hosted-organization-personal"
    | "hosted-organization-team" = "hosted-organization-personal",
) => ({
  organization: "Example-Org",
  page: "https://github.com/Example-Org/release-probe",
  preset,
  readManifest: async () => manifest,
  maintain: async () => maintain,
});

posixTest("the menu offers a release, a request or nothing", async () => {
  await withGitHub(
    { branch: "release", releaseAt: R0, checks: {} },
    async (release) => {
      expect(await release.offer(input(true))).toEqual({
        action: "release",
        branch: "release",
        repository: "Example-Org/release-probe",
      });
      expect((await release.offer(input(false)))?.action).toBe("request");
      expect(
        (await release.offer(input(true, "hosted-organization-team")))?.action,
      ).toBe("request");
      expect(
        await release.offer({
          ...input(true),
          page: "https://github.com/Other-Org/release-probe",
        }),
      ).toBeNull();
      expect(
        await release.offer({ ...input(true), readManifest: async () => ({}) }),
      ).toBeNull();
    },
  );
  await withGitHub(
    { branch: "main", releaseAt: R0, checks: {} },
    async (release) => {
      expect(await release.offer(input(true))).toBeNull();
    },
  );
});

posixTest(
  "the dialog offers the first-parent commits with their checks",
  async () => {
    await withGitHub(
      {
        branch: "release",
        releaseAt: R0,
        checks: { [M3]: runs({ name: "check", conclusion: "failure" }) },
      },
      async (release) => {
        const view = await release.candidates(input(true));
        expect(view.kind).toBe("release-candidates");
        if (view.kind !== "release-candidates") return;
        expect(view.base.sha).toBe(R0);
        expect(view.writer).toBe(true);
        expect(view.candidates.map((c) => [c.sha, c.checks])).toEqual([
          [M3, "failed"],
          [M2, "green"],
          [M1, "green"],
        ]);
      },
    );
  },
);

posixTest(
  "a move goes forward only, to a green commit, while the branch stands",
  async () => {
    await withGitHub(
      { branch: "release", releaseAt: R0, checks: {} },
      async (release, calls) => {
        expect(await release.move(input(true), R0, M2)).toEqual({
          kind: "release-allowed",
          sha: M2,
        });
        expect(calls.at(-1)).toEqual([
          "--method",
          "PATCH",
          "repos/Example-Org/release-probe/git/refs/heads/release",
          "-f",
          `sha=${M2}`,
          "-F",
          "force=false",
        ]);
        // Not offered: an inner commit of a pull request, or no maintain.
        expect((await release.move(input(true), R0, SIDE)).kind).toBe(
          "release-refused",
        );
        expect(await release.move(input(false), R0, M2)).toEqual({
          kind: "release-refused",
          reason: "not-offered",
        });
        // The branch moved since the dialog read it.
        expect(await release.move(input(true), M1, M2)).toEqual({
          kind: "release-refused",
          reason: "moved",
        });
      },
    );
    await withGitHub(
      {
        branch: "release",
        releaseAt: R0,
        checks: {
          [M3]: runs({ name: "check", status: "queued", conclusion: null }),
        },
      },
      async (release, calls) => {
        expect(await release.move(input(true), R0, M3)).toEqual({
          kind: "release-refused",
          reason: "not-offered",
        });
        expect(calls.some((args) => args[0] === "--method")).toBe(false);
      },
    );
    await withGitHub(
      {
        branch: "release",
        releaseAt: R0,
        checks: {},
        patch: {
          exitCode: 1,
          stdout: "",
          stderr: "gh: Repository rule violations found (HTTP 422)",
        },
      },
      async (release) => {
        expect(await release.move(input(true), R0, M1)).toEqual({
          kind: "release-refused",
          reason: "refused",
        });
      },
    );
  },
);
