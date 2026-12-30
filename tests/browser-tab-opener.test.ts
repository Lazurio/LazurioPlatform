import { deepStrictEqual } from "node:assert";
import { test } from "node:test";
import { parseHubTab, type TabOpener } from "../src/browser/contract/platform";
import {
  parseRemembered,
  rememberedSchema,
} from "../src/browser/people/remembered";
import { parseSleepState, sleepStateSchema } from "../src/browser/people/sleep";

const tab = { id: "D".repeat(32), url: "https://example.test/", title: "T" };
const time = "2026-01-01T00:00:00.000Z";
const live = (item: object) =>
  parseHubTab({ ...item, openedAt: time, usedAt: time, viewers: 0 }, false);
const sleeping = (item: object) =>
  parseSleepState(
    JSON.stringify({
      schema: sleepStateSchema,
      browser: "b",
      sleeping: [
        { ...item, openedAt: 1, usedAt: 1, sleptAt: 2, reason: "idle" },
      ],
    }),
  )?.sleeping;
const remembered = (item: object) =>
  parseRemembered(
    JSON.stringify({
      schema: rememberedSchema,
      tabs: [{ ...item, openedAt: 1, seenAt: 2 }],
    }),
    3,
  );

const unknown = { kind: "unknown" } as const;
const noStrip = { kind: "new-tab", strip: null } as const;
const strip = "a".repeat(64);
const cases: [string, unknown, TabOpener][] = [
  ["view", { kind: "view", extra: true }, { kind: "view" }],
  [
    "64-character strip",
    { kind: "new-tab", strip },
    { kind: "new-tab", strip },
  ],
  ["65-character strip", { kind: "new-tab", strip: `${strip}a` }, noStrip],
  ["missing strip", { kind: "new-tab" }, noStrip],
  [
    "agent",
    { kind: "agent", session: "a_1-z" },
    { kind: "agent", session: "a_1-z" },
  ],
  ["bad session", { kind: "agent", session: "a.b" }, unknown],
  ["65-character session", { kind: "agent", session: `${strip}a` }, unknown],
  [
    "page",
    { kind: "page", openerId: "ab".repeat(16) },
    { kind: "page", openerId: "AB".repeat(16) },
  ],
  ["bad page ID", { kind: "page", openerId: "X".repeat(32) }, unknown],
  ["null", null, unknown],
  ["missing", undefined, unknown],
  ["array", [], unknown],
  ["unrecognized kind", { kind: "robot" }, unknown],
  ["unknown", { kind: "unknown" }, unknown],
];

for (const [name, opener, expected] of cases) {
  const item = opener === undefined ? tab : { ...tab, opener };
  test(`live tab opener: ${name}`, () =>
    deepStrictEqual(live(item)?.opener, expected));
  test(`sleeping tab opener: ${name}`, () =>
    deepStrictEqual(sleeping(item)?.[0]?.opener, expected));
  test(`remembered tab opener: ${name}`, () =>
    deepStrictEqual(remembered(item)[0]?.opener, expected));
}

for (const invalid of [{ id: "bad" }, { title: null }]) {
  const item = { ...tab, ...invalid, opener: { kind: "view" } };
  const field = Object.keys(invalid)[0];
  test(`live tab rejects invalid ${field}`, () =>
    deepStrictEqual(live(item), null));
  test(`sleeping tabs skip invalid ${field}`, () =>
    deepStrictEqual(sleeping(item), []));
  test(`remembered tabs skip invalid ${field}`, () =>
    deepStrictEqual(remembered(item), []));
}
