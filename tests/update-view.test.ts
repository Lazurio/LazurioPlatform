import { expect, test } from "bun:test";
import { messages } from "../src/launchpad/messages";
import {
  noMemory,
  readMemory,
  type UpdateMemory,
} from "../src/launchpad/update-notice";
import type { PillStatus } from "../src/launchpad/update-pill";
import {
  applyRefusal,
  type CardInput,
  checkAge,
  dismissCard,
  fill,
  parsePillStatus,
  placement,
  startingForMs,
  updateCard,
} from "../src/launchpad/update-view";
import { updateError } from "../src/update/errors";

const now = Date.parse("2026-12-08T19:00:00.000Z");
// The worst real versions: a long release candidate on both sides.
const running = "0.1.38-rc.2";
const latest = "0.1.39-rc.12";
const notesUrl = "https://example.test/notes/v0.1.39-rc.12";
const status = (overrides: Partial<PillStatus> = {}): PillStatus => ({
  kind: "update-pill",
  state: "idle",
  running,
  active: running,
  latest: null,
  target: null,
  notesUrl: null,
  checkedAt: null,
  stale: false,
  supervised: true,
  restartRequired: false,
  action: null,
  error: null,
  errorSource: null,
  stateInvalid: null,
  ...overrides,
});
const offered: Partial<PillStatus> = {
  state: "available",
  latest,
  notesUrl,
  action: "update",
  checkedAt: new Date(now - 12 * 60_000).toISOString(),
};
const memory = (overrides: Partial<UpdateMemory> = {}): UpdateMemory => ({
  ...noMemory,
  ...overrides,
});
const card = (
  locale: string,
  overrides: Partial<PillStatus>,
  extra: Partial<Omit<CardInput, "status" | "copy">> = {},
) =>
  updateCard({
    status: status(overrides),
    memory: noMemory,
    refused: null,
    now,
    copy: messages(locale),
    ...extra,
  });

test("the age of the last verified check is coarse and visible", () => {
  const ago = (ms: number) => new Date(now - ms).toISOString();
  expect(checkAge(ago(0), now)).toBe("<1 min");
  expect(checkAge(ago(59_000), now)).toBe("<1 min");
  expect(checkAge(ago(12 * 60_000), now)).toBe("12 min");
  expect(checkAge(ago(3 * 60 * 60_000 + 5), now)).toBe("3 h");
  expect(checkAge(ago(49 * 60 * 60_000), now)).toBe("2 d");
  expect(checkAge("garbage", now)).toBe("<1 min");
  expect(fill("{a} and {b} and {c}", { a: "1", b: "2" })).toBe(
    "1 and 2 and {c}",
  );
});

test("up to date and a running check say nothing", () => {
  expect(card("en", {})).toBeNull();
  expect(
    card("en", { latest: running, checkedAt: offered.checkedAt ?? null }),
  ).toBeNull();
  expect(card("en", { state: "checking" })).toBeNull();
});

test("available: the version in the title, running and the notes below, Later and Update", () => {
  for (const locale of ["en", "cs"]) {
    const copy = messages(locale);
    expect(card(locale, offered)).toEqual({
      state: "available",
      quiet: false,
      title: fill(copy.updateAvailable, { version: latest }),
      detail: null,
      meta: fill(copy.updateRunning, { running }),
      stale: false,
      notesUrl,
      code: null,
      progress: false,
      action: { label: copy.updateAction, kind: "update", version: latest },
      dismiss: { label: copy.updateLater, kind: "later" },
      failure: null,
    });
  }
  expect(card("cs", offered)?.title).toBe(
    "K dispozici je Lazurio 0.1.39-rc.12",
  );
  expect(card("en", offered)?.title).toBe("Lazurio 0.1.39-rc.12 is available");
});

test("Later quiets that version only; a newer one speaks in full", () => {
  const later = memory({ later: { version: latest, until: now + 1 } });
  const quiet = card("en", offered, { memory: later });
  expect(quiet).toMatchObject({
    state: "available",
    quiet: true,
    dismiss: null,
    notesUrl: null,
    action: { kind: "update", version: latest },
  });
  expect(
    card("en", { ...offered, latest: "0.1.40" }, { memory: later })?.quiet,
  ).toBe(false);
  // A stale check stays visible even when quiet.
  expect(
    card(
      "en",
      {
        ...offered,
        stale: true,
        checkedAt: new Date(now - 30 * 60 * 60_000).toISOString(),
      },
      { memory: later },
    ),
  ).toMatchObject({ quiet: true, stale: true });
});

test("updating: starting, downloading, activating and the restart, never with a button", () => {
  const copy = messages("cs");
  const started = memory({
    started: { from: running, to: latest, at: now - 1000 },
  });
  // The click is sent; the server does not report the run yet.
  expect(card("cs", offered, { memory: started })).toMatchObject({
    state: "updating",
    title: fill(copy.updateUpdating, { version: latest }),
    detail: copy.updateStarting,
    progress: true,
    action: null,
    dismiss: null,
  });
  // Not forever: a start that never shows returns to the offer.
  expect(
    card("cs", offered, {
      memory: memory({
        started: { from: running, to: latest, at: now - startingForMs },
      }),
    })?.state,
  ).toBe("available");
  expect(
    card("cs", { ...offered, state: "downloading", action: null }),
  ).toMatchObject({
    state: "updating",
    detail: copy.updateDownloading,
    progress: true,
    action: null,
  });
  // The run names its own version, not a newer one learned meanwhile.
  expect(
    card("cs", {
      ...offered,
      latest: "0.1.40",
      target: latest,
      state: "downloading",
    })?.title,
  ).toBe(fill(copy.updateUpdating, { version: latest }));
  expect(
    card("cs", { ...offered, state: "activating", active: latest }),
  ).toMatchObject({ state: "updating", detail: copy.updateActivating });
  // The restart is said, not clicked.
  expect(
    card("cs", {
      ...offered,
      state: "activating",
      active: latest,
      restartRequired: true,
      action: "restart",
    }),
  ).toMatchObject({
    state: "updating",
    title: fill(copy.updateInstalled, { version: latest }),
    detail: copy.updateRestart,
    progress: false,
    action: null,
  });
});

test("done only once the running Lazurio is the version this browser asked for", () => {
  const copy = messages("en");
  const started = memory({
    started: { from: running, to: latest, at: now - 5 * 60_000 },
  });
  // Switched but not yet restarted: still updating, never optimistic.
  expect(
    card(
      "en",
      { ...offered, state: "activating", active: latest },
      {
        memory: started,
      },
    )?.state,
  ).toBe("updating");
  const done = card(
    "en",
    { running: latest, active: latest, latest, notesUrl },
    { memory: started },
  );
  expect(done).toMatchObject({
    state: "done",
    quiet: false,
    title: fill(copy.updateDone, { version: latest }),
    notesUrl,
    dismiss: { kind: "close" },
    action: null,
  });
  // Without this browser's click there is no "done" to claim.
  expect(card("en", { running: latest, active: latest, latest })).toBeNull();
  // A newer release offered after the update: done first, the offer after.
  expect(
    card(
      "en",
      { ...offered, running: latest, active: latest, latest: "0.1.40" },
      { memory: started },
    )?.state,
  ).toBe("done");
});

test("failed: a readable code, Retry and Close; a failed check is only a quiet line", () => {
  for (const locale of ["en", "cs"]) {
    const copy = messages(locale);
    const failed = card(locale, {
      ...offered,
      action: "retry",
      error: updateError("activation-failed", { from: running }),
      errorSource: "update",
    });
    expect(failed).toEqual({
      state: "failed",
      quiet: false,
      title: fill(copy.updateFailedTitle, { version: latest }),
      detail: fill(copy.updateFailedDetail, { running }),
      meta: null,
      stale: false,
      notesUrl: null,
      code: fill(copy.updateCode, { code: "activation-failed" }),
      progress: false,
      action: { label: copy.updateRetry, kind: "retry", version: latest },
      dismiss: { label: copy.updateClose, kind: "close" },
      failure: `failed:${latest}:activation-failed`,
    });
    // Close quiets this failure; Retry stays.
    expect(
      card(
        locale,
        {
          ...offered,
          action: "retry",
          error: updateError("activation-failed", { from: running }),
          errorSource: "update",
        },
        {
          memory: memory({
            closed: {
              key: `failed:${latest}:activation-failed`,
              until: now + 1,
            },
          }),
        },
      ),
    ).toMatchObject({ quiet: true, dismiss: null, action: { kind: "retry" } });
  }
  // A refused click (the server's code) fails the same way, until the next.
  expect(
    card("en", offered, { refused: { version: latest, code: "busy" } }),
  ).toMatchObject({ state: "failed", code: "Code: busy" });
  // Nothing to retry where the release needs a newer installer.
  expect(
    card("en", {
      ...offered,
      action: null,
      error: updateError("reinstall-required"),
      errorSource: "check",
    }),
  ).toMatchObject({
    state: "failed",
    action: null,
    detail: fill(messages("en").updateReinstall, { running }),
  });
  // A failed check alone: not a failed update, a quiet line with its code.
  expect(
    card("en", {
      error: updateError("network-unavailable"),
      errorSource: "check",
    }),
  ).toMatchObject({
    state: "check",
    quiet: true,
    code: "Code: network-unavailable",
    action: null,
  });
  // In Czech too it says the check failed, not that a release failed
  // verification (QA of #1532).
  expect(
    card("cs", {
      error: updateError("network-unavailable"),
      errorSource: "check",
    })?.title,
  ).toBe("Nepodařilo se zjistit, jestli je nová verze");
  // A failed check with a release known still offers it.
  expect(
    card("en", {
      ...offered,
      action: "retry",
      error: updateError("network-unavailable"),
      errorSource: "check",
    }),
  ).toMatchObject({
    state: "available",
    action: { label: "Update", kind: "retry" },
  });
});

test("state that needs a person is a failure without an action", () => {
  expect(card("cs", { stateInvalid: "update/high-water" })).toMatchObject({
    state: "failed",
    title: messages("cs").updateAttention,
    code: "Kód: state-invalid",
    action: null,
    dismiss: { kind: "close" },
  });
});

test("one place: the column beside the page, otherwise the top of the page; quiet stays in the column", () => {
  const full = card("en", offered);
  const quiet = card("en", offered, {
    memory: memory({ later: { version: latest, until: now + 1 } }),
  });
  if (full === null || quiet === null) throw new Error("no card");
  expect(placement(full, true)).toBe("column");
  expect(placement(full, false)).toBe("page");
  expect(placement(quiet, false)).toBe("column");
});

test("the card says nothing about the Folder or a command, in any state or language", () => {
  // The Folder's refresh is part of the update (F17's addendum of
  // 2026-10-30): a person never reads that one is needed, nor a command.
  const states: Partial<PillStatus>[] = [
    offered,
    { ...offered, state: "downloading" },
    { ...offered, state: "activating", active: latest },
    { ...offered, state: "activating", restartRequired: true, active: latest },
    {
      ...offered,
      action: "retry",
      error: updateError("activation-failed"),
      errorSource: "update",
    },
    { stateInvalid: "/base/update/high-water" },
    { error: updateError("network-unavailable"), errorSource: "check" },
  ];
  for (const locale of ["en", "cs"])
    for (const overrides of states) {
      const view = card(locale, overrides);
      expect(view).not.toBeNull();
      expect(JSON.stringify(view)).not.toMatch(
        /Folder|folder-refresh|profile-update|lazurio /,
      );
    }
});

test("a check over a day old is shown by its age in every state the card shows (#1532 review)", () => {
  for (const locale of ["en", "cs"]) {
    const copy = messages(locale);
    const old = {
      stale: true,
      checkedAt: new Date(now - 30 * 60 * 60_000).toISOString(),
    };
    const warning = fill(copy.updateStale, { age: "1 d" });
    const started = memory({
      started: { from: running, to: latest, at: now - 1000 },
    });
    const cases: [string, Partial<PillStatus>, Partial<CardInput>][] = [
      ["available", offered, {}],
      [
        "available, after Later",
        offered,
        { memory: memory({ later: { version: latest, until: now + 1 } }) },
      ],
      ["starting", offered, { memory: started }],
      ["downloading", { ...offered, state: "downloading", action: null }, {}],
      [
        "activating",
        { ...offered, state: "activating", active: latest, action: null },
        {},
      ],
      [
        "restart required",
        {
          ...offered,
          state: "activating",
          active: latest,
          restartRequired: true,
          action: "restart",
        },
        {},
      ],
      [
        "failed",
        {
          ...offered,
          action: "retry",
          error: updateError("activation-failed"),
          errorSource: "update",
        },
        {},
      ],
      [
        "failed, after Close",
        {
          ...offered,
          action: "retry",
          error: updateError("activation-failed"),
          errorSource: "update",
        },
        {
          memory: memory({
            closed: {
              key: `failed:${latest}:activation-failed`,
              until: now + 1,
            },
          }),
        },
      ],
      ["state-invalid", { stateInvalid: "update/high-water" }, {}],
      [
        "done",
        { running: latest, active: latest, latest },
        { memory: started },
      ],
      [
        "failed check",
        { error: updateError("network-unavailable"), errorSource: "check" },
        {},
      ],
    ];
    for (const [name, overrides, extra] of cases) {
      const view = card(locale, { ...overrides, ...old }, extra);
      expect({ name, meta: view?.meta, stale: view?.stale }).toEqual({
        name,
        meta: warning,
        stale: true,
      });
    }
  }
});

test("what a click was answered: it started, the offer is an older one, or a code", () => {
  expect(applyRefusal(true, { kind: "started" })).toBeNull();
  expect(applyRefusal(false, { kind: "stale" })).toEqual({ code: null });
  expect(applyRefusal(false, { kind: "error", code: "busy" })).toEqual({
    code: "busy",
  });
  for (const unknown of [null, "", {}, { code: 1 }])
    expect(applyRefusal(false, unknown)).toEqual({ code: "internal" });
  // Only a kept answer is a start.
  expect(applyRefusal(false, { kind: "started" })).toEqual({
    code: "internal",
  });
});

test("Later and Close are remembered for what the card said", () => {
  const kept = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  const offer = card("en", offered);
  if (offer === null) throw new Error("no offer");
  dismissCard(storage, offer, latest, now);
  expect(readMemory(storage, now).later?.version).toBe(latest);
  const invalid = card("en", { stateInvalid: "/state" });
  if (invalid === null) throw new Error("no failure");
  dismissCard(storage, invalid, latest, now);
  expect(readMemory(storage, now).closed?.key).toBe("state-invalid:/state");
});

test("an answer that is no status is not taken for one", () => {
  expect(parsePillStatus(status())).toEqual(status());
  for (const other of [
    null,
    "<h1>Bad gateway</h1>",
    { error: "closing" },
    { ...status(), state: "unknown" },
    { ...status(), running: null },
    { ...status(), error: {} },
  ])
    expect(parsePillStatus(other)).toBeNull();
});
