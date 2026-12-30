import { describe, expect, test } from "bun:test";
import type {
  ContentItem,
  ContentJob,
} from "@lazurio/platform/launchpad/content-client";
import type { TourFacts } from "@lazurio/platform/launchpad/first-run";
import { messages } from "@lazurio/platform/launchpad/messages";
import {
  type ContentReading,
  contentFactOf,
  contentRows,
  installProblem,
} from "./contentView";

const copy = messages("en");
const item = (
  login: string,
  state: ContentItem["state"],
  reason?: string,
): ContentItem => ({
  kind: "organization",
  login,
  state,
  ...(reason === undefined ? {} : { reason }),
});
const reading = (
  items: readonly ContentItem[],
  job: ContentJob | null = null,
  preparers: readonly string[] = [],
): ContentReading => ({ list: { allowed: true, items }, job, preparers });
const facts = (
  of: ContentReading,
  more: Partial<TourFacts> = {},
): TourFacts => ({
  preset: "hosted-organization-personal",
  ai: "connected",
  github: "connected",
  content: contentFactOf(of),
  ...more,
});
const rows = (of: ContentReading, more?: Partial<TourFacts>) =>
  contentRows(of, facts(of, more), copy);
const stopped = (code: string): ContentJob => ({
  id: "1",
  state: "failed",
  steps: [],
  failure: {
    item: { kind: "organization", login: "a" },
    key: "root",
    code,
    detail: "exit 1",
  },
});

describe("the Environment's content", () => {
  test("is downloaded here once its turn comes", () => {
    const missing = reading([item("a", "absent")]);
    expect(rows(missing).action).toEqual({
      label: copy.setupDownload,
      disabled: false,
    });
    expect(rows(missing, { ai: "missing" })).toMatchObject({
      action: null,
      note: copy.contentNeedsAi,
    });
    expect(rows(missing, { github: "missing" })).toMatchObject({
      action: null,
      note: copy.contentNeedsGithub,
    });
    // Nothing is offered on facts nobody knows yet.
    expect(contentRows(missing, null, copy)).toMatchObject({
      action: null,
      note: null,
    });
  });

  test("a stop leads to an agent, to the AI it needs, or to an Admin", () => {
    const stop = (code: string, preparers: readonly string[] = []) =>
      reading([item("a", "absent")], stopped(code), preparers);
    const row = (of: ContentReading, more?: Partial<TourFacts>) =>
      rows(of, more).rows[0];
    expect(row(stop("x"))?.failure?.resolve).toBe("chat");
    expect(row(stop("x"))?.prompt).toContain("exit 1");
    expect(row(stop("x"), { ai: "missing" })).toMatchObject({
      failure: { resolve: "ai" },
      prompt: null,
    });
    expect(row(stop("root-not-found"))).toMatchObject({
      failure: { resolve: "admin" },
      prompt: null,
    });
    expect(row(stop("root-not-found", ["a"]))?.failure?.resolve).toBe("chat");
  });

  test("an Organization that is here and cannot run is an agent's to fix", () => {
    const [row] = rows(
      reading([item("a", "present", "organization-conflict")]),
    ).rows;
    expect(row?.conflict).toBe(true);
    expect(row?.prompt).toContain("a");
  });

  test("a start that did not happen says why", () => {
    expect(installProblem({ kind: "started", job: "1" }, copy)).toBeNull();
    expect(installProblem({ kind: "running", job: "1" }, copy)).toBeNull();
    expect(
      installProblem({ kind: "refused", reason: "ai-missing" }, copy),
    ).toBe(copy.contentRefusedAi);
    expect(installProblem({ kind: "failed" }, copy)).toBe(
      copy.contentStartFailed,
    );
  });
});
