import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  type Advisory,
  type Assessments,
  bunProblems,
  recordFile,
} from "../scripts/release-bun";

// Whether Lazurio may be released with its Bun (root decision 0267): what
// upstream published decides, unless this repository assessed it.

const now = new Date("2026-12-29T12:00:00Z");
const release = (version: string, publishedAt: string) => ({
  version,
  publishedAt,
});
const advisory = (extra: Partial<Advisory> = {}): Advisory => ({
  id: "GHSA-aaaa-bbbb-cccc",
  severity: "high",
  summary: "Synthetic",
  affected: [{ range: ">= 1.4.0, < 1.5.1", patched: "1.5.1" }],
  ...extra,
});
const problems = (
  input: Partial<Parameters<typeof bunProblems>[0]>,
): string[] =>
  bunProblems({
    bun: "1.5.0",
    releases: [release("1.5.0", "2026-12-18T22:02:22Z")],
    advisories: [],
    assessed: {},
    now,
    ...input,
  });
const assessed = (id: string, extra: Record<string, unknown> = {}) =>
  ({
    [id]: {
      bun: "1.5.0",
      reviewed_at: "2026-12-29",
      reason: "Lazurio serves no HTTP/3.",
      ...extra,
    },
  }) as Assessments;

test("a newer stable Bun may wait a week, not longer, whatever came after it", () => {
  expect(problems({})).toEqual([]);
  const week = [release("1.5.1", "2026-12-22T12:00:00Z")];
  expect(problems({ releases: week })).toEqual([]);
  const late = [release("1.5.1", "2026-12-22T11:59:59Z")];
  expect(problems({ releases: late })).toHaveLength(1);
  expect(
    problems({
      releases: [...late, release("1.5.2", "2026-12-29T00:00:00Z")],
    })[0],
  ).toStartWith("Bun 1.5.1 has been out since 2026-12-22");
  // An older line's fix is not above ours, and a date that cannot be read
  // does not excuse.
  expect(
    problems({ releases: [release("1.4.6", "2026-11-01T00:00:00Z")] }),
  ).toEqual([]);
  expect(problems({ releases: [release("1.5.1", "soon")] })).toHaveLength(1);
});

test("an advisory rated high or critical refuses the version it affects; one that cannot be judged refuses too", () => {
  for (const severity of ["high", "critical", null])
    expect(problems({ advisories: [advisory({ severity })] })).toHaveLength(1);
  for (const severity of ["low", "medium"])
    expect(problems({ advisories: [advisory({ severity })] })).toEqual([]);
  const affected = (range: string | null, patched: string | null) =>
    problems({ advisories: [advisory({ affected: [{ range, patched }] })] })
      .length === 1;
  expect(affected("< 1.5.0", "1.5.0")).toBe(false);
  // Fixed, though the publisher left the range open.
  expect(affected(">= 1.0.0", "1.4.5")).toBe(false);
  expect(affected("= 1.4.5", null)).toBe(false);
  expect(affected("<= 1.5.0", null)).toBe(true);
  expect(affected("before 1.5", null)).toBe(true);
  expect(affected(null, null)).toBe(true);
  expect(problems({ advisories: [advisory({ affected: [] })] })).toHaveLength(
    1,
  );
});

test("an assessment in the repository lets exactly this version go on, with its date and reason", async () => {
  const found = {
    releases: [release("1.5.1", "2026-12-01T00:00:00Z")],
    advisories: [advisory()],
  };
  const id = "GHSA-aaaa-bbbb-cccc";
  expect(
    problems({ ...found, assessed: { ...assessed("1.5.1"), ...assessed(id) } }),
  ).toEqual([]);
  expect(problems({ ...found, assessed: assessed(id) })).toHaveLength(1);
  for (const broken of [
    { bun: "1.4.5" },
    { reason: " " },
    { reviewed_at: "today" },
  ])
    expect(problems({ ...found, assessed: assessed(id, broken) })).toHaveLength(
      2,
    );
  // The record itself is there to be filled in.
  expect(typeof JSON.parse(await readFile(recordFile, "utf8")).assessed).toBe(
    "object",
  );
});
