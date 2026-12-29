import { expect, test } from "bun:test";
import {
  observePaymentCards,
  paymentCardsReasons,
  paymentCardsVerdict,
} from "../src/browser/payment-cards";
import type { CdpConnection, CdpEvent } from "../src/browser/people/cdp";
import {
  browserExtensionIdOf,
  browserExtensionWorker,
} from "../src/browser/people/extension";
import type { EnvironmentBrowserObservation } from "../src/browser/units";
import {
  doctorCheckIds,
  doctorGroupOf,
  doctorReasons,
} from "../src/doctor/doctor";

// F39's addendum of 2026-11-15, Pablo's review of #994: whether Chrome's
// saving and filling of payment cards is really off in the Environment
// browser is read from Chrome itself, through the Lazurio extension's worker
// over DevTools on loopback. A protection that does not hold, or cannot be
// read, is never reported as holding; doctor warns and never fails.

const directory = "/home/person/.local/share/lazurio-browser/extension";
const id = browserExtensionIdOf(directory);
const workerUrl = `chrome-extension://${id}/${browserExtensionWorker}`;
const browserOk: EnvironmentBrowserObservation = { outcome: "ok" };

type Answer = Readonly<{
  value?: unknown;
  levelOfControl?: unknown;
  version?: unknown;
}>;

/** A scripted DevTools peer of the Environment browser: its targets, the
 * extension's worker as Chrome reports it, what `startWorker` does, and what
 * the worker answers. Every call is recorded. */
function peer(
  options: Readonly<{
    /** The worker's state in turn, one step per wait: its status and whether
     * it runs. None: Chrome knows no worker of the extension. */
    states?: readonly (readonly [status: string, runningStatus: string])[];
    wakes?: boolean;
    answer?: Answer | "throws";
    targets?: readonly Record<string, unknown>[];
    otherWorker?: boolean;
  }> = {},
) {
  const calls: {
    method: string;
    params: Record<string, unknown>;
    sessionId?: string;
  }[] = [];
  const states = [...(options.states ?? [["activated", "running"] as const])];
  const listeners: ((event: CdpEvent) => void)[] = [];
  let watching: string | undefined;
  let closed = false;
  const sessions = new Map<string, string>();
  let next = 1;
  const others = options.targets ?? [
    {
      targetId: "UI",
      type: "browser_ui",
      url: "chrome://omnibox-popup.top-chrome/",
    },
    { targetId: "TAB", type: "page", url: "https://shop.example/checkout" },
  ];
  /** Chrome tells every change of a worker to a session that enabled the
   * domain, and the state there is right after. */
  const report = () => {
    const [state] = states;
    const version = (url: string, name: string, of: readonly string[]) => ({
      versionId: name,
      registrationId: name,
      scriptURL: url,
      status: of[0],
      runningStatus: of[1],
      ...(of[1] === "running" ? { targetId: name } : {}),
    });
    const versions = [
      ...(options.otherWorker
        ? [
            version(
              "chrome-extension://abcdefghijklmnopabcdefghijklmnop/background.js",
              "OTHER",
              ["activated", "running"],
            ),
          ]
        : []),
      ...(state === undefined ? [] : [version(workerUrl, "WORKER", state)]),
    ];
    if (watching !== undefined)
      for (const listener of listeners)
        listener({
          method: "ServiceWorker.workerVersionUpdated",
          params: { versions },
          sessionId: watching,
        });
  };
  const connection: CdpConnection = {
    send: async (method, params = {}, sessionId) => {
      calls.push({
        method,
        params: { ...params },
        ...(sessionId === undefined ? {} : { sessionId }),
      });
      switch (method) {
        case "Target.getTargets":
          return { targetInfos: others };
        case "Target.attachToTarget": {
          const session = `S${next++}`;
          sessions.set(session, String(params.targetId));
          return { sessionId: session };
        }
        case "ServiceWorker.enable":
          watching = sessionId;
          report();
          return {};
        case "ServiceWorker.startWorker":
          if (options.wakes ?? true)
            states.splice(
              0,
              1,
              ["activated", "starting"],
              ["activated", "running"],
            );
          return {};
        case "Runtime.evaluate": {
          if (sessions.get(String(sessionId)) !== "WORKER")
            throw new Error("not the worker");
          const answer = options.answer ?? {
            value: false,
            levelOfControl: "controlled_by_this_extension",
          };
          if (answer === "throws")
            return {
              result: { type: "object" },
              exceptionDetails: { text: "Uncaught" },
            };
          return { result: { type: "object", value: answer } };
        }
        default:
          throw new Error(`unexpected ${method}`);
      }
    },
    onEvent: (listener) => {
      listeners.push(listener);
    },
    onClose: () => {},
    close: () => {
      closed = true;
    },
  };
  /** The check waits: the worker's next state. */
  const step = () => {
    if (states.length > 1) states.shift();
    report();
  };
  return { connection, calls, step, closed: () => closed };
}

const observe = (
  p: ReturnType<typeof peer>,
  browser: EnvironmentBrowserObservation = browserOk,
  version: string | null = null,
) =>
  observePaymentCards({
    browser,
    extension: { id, version },
    connect: async () => p.connection,
    sleep: async () => p.step(),
  });

test("the card protection holds only when Chrome says the setting is off and held by the Lazurio extension, or off by a policy", () => {
  expect(
    paymentCardsVerdict({
      value: false,
      levelOfControl: "controlled_by_this_extension",
    }),
  ).toEqual({ outcome: "ok" });
  // A Chrome policy that turns it off holds even against the settings page.
  expect(
    paymentCardsVerdict({ value: false, levelOfControl: "not_controllable" }),
  ).toEqual({
    outcome: "ok",
    context: { cardControl: "not_controllable" },
  });
  // On: a policy, another extension, or the person's own choice turned it on.
  for (const levelOfControl of [
    "not_controllable",
    "controlled_by_other_extensions",
    "controllable_by_this_extension",
    "controlled_by_this_extension",
  ])
    expect(paymentCardsVerdict({ value: true, levelOfControl })).toEqual({
      outcome: "warn",
      reason: "payment-cards-unprotected",
      context: { cardControl: levelOfControl },
    });
  // Off now, but not held: the settings page or another extension can turn
  // it on, and Chrome then offers "Save card?" outside the page.
  for (const levelOfControl of [
    "controlled_by_other_extensions",
    "controllable_by_this_extension",
  ])
    expect(paymentCardsVerdict({ value: false, levelOfControl })).toEqual({
      outcome: "warn",
      reason: "payment-cards-not-held",
      context: { cardControl: levelOfControl },
    });
  // Anything else is an answer nobody can trust.
  for (const answer of [
    undefined,
    null,
    {},
    { value: "false" },
    { value: false },
    { value: false, levelOfControl: "maybe" },
  ])
    expect(paymentCardsVerdict(answer)).toEqual({
      outcome: "warn",
      reason: "payment-cards-unverified",
      context: { cardCause: "unexpected-answer" },
    });
});

test("doctor reads the setting from the running worker of the Lazurio extension, read only", async () => {
  const p = peer({ otherWorker: true });
  expect(await observe(p)).toEqual({ outcome: "ok" });
  const evaluate = p.calls.find((call) => call.method === "Runtime.evaluate");
  const expression = String(evaluate?.params.expression);
  // It reads Chrome's setting and never sets or clears it.
  expect(expression).toContain(
    "chrome.privacy.services.autofillCreditCardEnabled.get(",
  );
  expect(expression).not.toMatch(/\.(set|clear)\(/);
  expect(evaluate?.params).toMatchObject({
    awaitPromise: true,
    returnByValue: true,
  });
  // No tab, window or worker is opened, closed or stopped, nothing is woken
  // when the worker runs, and the connection, which holds the two sessions,
  // is closed.
  expect(p.calls.map((call) => call.method)).toEqual([
    "Target.getTargets",
    "Target.attachToTarget",
    "ServiceWorker.enable",
    "Target.attachToTarget",
    "Runtime.evaluate",
  ]);
  expect(p.calls[1]?.params).toEqual({ targetId: "UI", flatten: true });
  expect(p.calls[3]?.params).toEqual({ targetId: "WORKER", flatten: true });
  expect(p.closed()).toBe(true);
});

test("a worker that Chrome still installs is left alone until it is installed and runs", async () => {
  // A question about the setting while Chrome installs the worker hangs and
  // leaves the extension without its worker until the browser starts again
  // (measured on 159, #978).
  const p = peer({
    states: [
      ["new", "starting"],
      ["installing", "running"],
      ["activating", "running"],
      ["activated", "running"],
    ],
  });
  let attached = 0;
  const observed = observePaymentCards({
    browser: browserOk,
    extension: { id, version: null },
    connect: async () => p.connection,
    sleep: async () => {
      // Only Chrome's own interface so far, never the worker.
      attached = p.calls.filter(
        (call) => call.method === "Target.attachToTarget",
      ).length;
      expect(attached).toBe(1);
      p.step();
    },
  });
  expect(await observed).toEqual({ outcome: "ok" });
  expect(attached).toBe(1);
  expect(p.calls.map((call) => call.method)).not.toContain(
    "ServiceWorker.startWorker",
  );
  // One that never gets there is not asked at all.
  const stuck = peer({ states: [["installing", "running"]] });
  expect(await observe(stuck)).toEqual({
    outcome: "warn",
    reason: "payment-cards-unverified",
    context: { cardCause: "extension-not-running" },
  });
  expect(stuck.calls.map((call) => call.method)).not.toContain(
    "Runtime.evaluate",
  );
});

test("a stopped worker is started over DevTools from Chrome's own interface, never a person's tab, then read", async () => {
  const p = peer({ states: [["activated", "stopped"]] });
  expect(await observe(p)).toEqual({ outcome: "ok" });
  expect(p.calls.map((call) => call.method)).toEqual([
    "Target.getTargets",
    "Target.attachToTarget",
    "ServiceWorker.enable",
    "ServiceWorker.startWorker",
    "Target.attachToTarget",
    "Runtime.evaluate",
  ]);
  expect(p.calls[1]?.params).toEqual({ targetId: "UI", flatten: true });
  expect(p.calls[3]).toMatchObject({
    params: { scopeURL: `chrome-extension://${id}/` },
    sessionId: "S1",
  });
  // Without Chrome's interface targets, a page's session starts it.
  const pageOnly = peer({
    states: [["activated", "stopped"]],
    targets: [{ targetId: "TAB", type: "page", url: "https://shop.example/" }],
  });
  expect(await observe(pageOnly)).toEqual({ outcome: "ok" });
  expect(pageOnly.calls[1]?.params).toEqual({ targetId: "TAB", flatten: true });
});

test("a worker of another version than the one next to the profile is a warning, once the setting holds", async () => {
  const held = {
    value: false,
    levelOfControl: "controlled_by_this_extension",
    version: "1.20816.28326",
  };
  expect(
    await observe(peer({ answer: held }), browserOk, "1.20816.28326"),
  ).toEqual({ outcome: "ok" });
  expect(await observe(peer({ answer: held }), browserOk, "1.20817.9")).toEqual(
    { outcome: "warn", reason: "browser-extension-outdated" },
  );
  // A setting that does not hold is what doctor says first.
  expect(
    await observe(
      peer({ answer: { ...held, value: true } }),
      browserOk,
      "1.20817.9",
    ),
  ).toMatchObject({ reason: "payment-cards-unprotected" });
});

test("a protection that does not hold or cannot be read is a warning, never ok and never fail", async () => {
  // A policy or another extension turned card saving on.
  expect(
    await observe(
      peer({ answer: { value: true, levelOfControl: "not_controllable" } }),
    ),
  ).toEqual({
    outcome: "warn",
    reason: "payment-cards-unprotected",
    context: { cardControl: "not_controllable" },
  });
  // Another extension holds it.
  expect(
    await observe(
      peer({
        answer: {
          value: false,
          levelOfControl: "controlled_by_other_extensions",
        },
      }),
    ),
  ).toEqual({
    outcome: "warn",
    reason: "payment-cards-not-held",
    context: { cardControl: "controlled_by_other_extensions" },
  });
  // The extension is turned off or not loaded: Chrome knows no worker of it,
  // and another extension's worker is never read instead.
  const off = peer({ states: [], otherWorker: true });
  expect(await observe(off)).toEqual({
    outcome: "warn",
    reason: "payment-cards-unverified",
    context: { cardCause: "extension-not-running" },
  });
  expect(off.calls.some((call) => call.method === "Runtime.evaluate")).toBe(
    false,
  );
  expect(off.closed()).toBe(true);
  // Its worker does not start.
  expect(
    await observe(peer({ states: [["activated", "stopped"]], wakes: false })),
  ).toMatchObject({ context: { cardCause: "extension-not-running" } });
  // The worker cannot answer (no privacy permission, an older worker).
  expect(await observe(peer({ answer: "throws" }))).toEqual({
    outcome: "warn",
    reason: "payment-cards-unverified",
    context: { cardCause: "worker-unreadable" },
  });
  // No interface or page target to ask Chrome through.
  expect(await observe(peer({ targets: [] }))).toEqual({
    outcome: "warn",
    reason: "payment-cards-unverified",
    context: { cardCause: "extension-not-running" },
  });
  // DevTools does not answer.
  expect(
    await observePaymentCards({
      browser: browserOk,
      extension: { id, version: null },
      connect: async () => {
        throw new Error("refused");
      },
      sleep: async () => {},
    }),
  ).toEqual({
    outcome: "warn",
    reason: "payment-cards-unverified",
    context: { cardCause: "browser-unreachable" },
  });
});

test("without a running Environment browser the check is skipped, as the browser's own", async () => {
  const p = peer();
  expect(
    await observe(p, { outcome: "skipped", reason: "not-hosted" }),
  ).toEqual({
    outcome: "skipped",
    reason: "not-hosted",
  });
  for (const reason of [
    "browser-unit-not-loaded",
    "browser-unit-failed",
    "browser-unit-inactive",
    "browser-not-answering",
  ])
    expect(await observe(p, { outcome: "warn", reason })).toEqual({
      outcome: "skipped",
      reason: "browser-not-running",
    });
  expect(p.calls).toEqual([]);
  // The view not answering leaves the browser itself to be read.
  expect(
    await observe(p, { outcome: "warn", reason: "browser-view-not-answering" }),
  ).toEqual({ outcome: "ok" });
});

test("the extension's id is Chrome's id of an unpacked extension: from the real path of its directory", async () => {
  // Chrome for Testing 156 loaded this repository's extension from
  // ~/.local/share/lazurio-browser/extension of a home at this path under
  // the id it reported over DevTools (F39's addendum of 2026-11-15).
  expect(
    browserExtensionIdOf(
      "/home/station-01/.local/share/lazurio-browser/extension",
    ),
  ).toBe("oegabammdcoeeggajigofdobfdemknpo");
  expect(id).toMatch(/^[a-p]{32}$/);
});

test("doctor carries the check in the Machine group with its reasons", () => {
  expect(doctorCheckIds).toContain("browser-payment-cards");
  expect(doctorGroupOf["browser-payment-cards"]).toBe("machine");
  for (const reason of paymentCardsReasons)
    expect(doctorReasons).toContain(reason);
});
