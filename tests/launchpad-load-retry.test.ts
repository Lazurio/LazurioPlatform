import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// The Launchpad's page whose script never arrived (#1610), its inline script
// run here with a stand-in browser: it asks for the script again after ever
// longer waits, reloads only on an answer a reload can use and at most three
// times by itself, and never reloads a page that is only slow. A real
// dropped connection is a browser's to show, not this test's.

const source = /<script data-lazurio-load-retry>([\s\S]*?)<\/script>/.exec(
  await readFile(
    join(import.meta.dir, "..", "src", "launchpad", "index.html"),
    "utf8",
  ),
)?.[1];
if (source === undefined) throw new Error("No load retry in the page");
const run = new Function(
  "document",
  "history",
  "location",
  "performance",
  "fetch",
  "setTimeout",
  "clearTimeout",
  "window",
  source,
);

type Answer = () => Promise<unknown>;
const file = (chunks = 2): Answer => {
  return async () => ({
    type: "basic",
    status: 200,
    ok: true,
    body: {
      getReader: () => ({ read: async () => ({ done: chunks-- <= 0 }) }),
    },
  });
};
const refused = (status: number): Answer => {
  return async () => ({ type: "basic", status, ok: false });
};
const offline: Answer = () => Promise.reject(new TypeError("Failed to fetch"));

function page(
  options: Readonly<{ state?: unknown; answer: Answer; whole?: boolean }>,
) {
  let now = 0;
  let ids = 0;
  let answer = options.answer;
  const timers = new Map<number, { at: number; run: () => void }>();
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const listen = (
    name: string,
    listener: (event: unknown) => void,
    options?: { signal?: AbortSignal },
  ) => {
    listeners.set(name, [...(listeners.get(name) ?? []), listener]);
    options?.signal?.addEventListener("abort", () => {
      listeners.set(
        name,
        (listeners.get(name) ?? []).filter((item) => item !== listener),
      );
    });
  };
  const script = { src: "https://launchpad.example/chunk-1.js" };
  const attributes = new Set<string>();
  const elements: Record<string, Record<string, unknown>> = {
    "load-retry": { hidden: true },
    "load-retry-waiting": { hidden: false },
    "load-retry-stopped": { hidden: true },
    "load-retry-now": {},
    ...(options.whole === false ? {} : { buddy: {} }),
  };
  const document = {
    hidden: false,
    documentElement: {
      hasAttribute: (name: string) => attributes.has(name),
      setAttribute: (name: string) => attributes.add(name),
      removeAttribute: (name: string) => attributes.delete(name),
    },
    querySelector: () => script,
    getElementById: (id: string) => elements[id] ?? null,
    addEventListener: listen,
  };
  const history = {
    state: (options.state ?? null) as unknown,
    writes: 0,
    replaceState(state: unknown) {
      this.writes += 1;
      this.state = state;
    },
  };
  const asked: number[] = [];
  const looks: number[] = [];
  let reloads = 0;
  run(
    document,
    history,
    { href: "https://launchpad.example/", reload: () => reloads++ },
    { now: () => now },
    (_: string, init: { signal: AbortSignal; method?: string }) => {
      (init.method === "HEAD" ? looks : asked).push(now);
      return Promise.race([
        answer(),
        new Promise((_, reject) =>
          init.signal.addEventListener("abort", () => reject(new Error())),
        ),
      ]);
    },
    (task: () => void, ms: number) => {
      ids += 1;
      timers.set(ids, { at: now + ms, run: task });
      return ids;
    },
    (id: number) => timers.delete(id),
    { addEventListener: listen },
  );
  const settle = () => new Promise((done) => setImmediate(done));
  return {
    script,
    document,
    history,
    asked,
    looks,
    timers,
    listening: () => [...listeners.values()].flat().length,
    reloads: () => reloads,
    answer: (next: Answer) => {
      answer = next;
    },
    start: () => {
      for (const listener of listeners.get("lazurio-started") ?? [])
        listener({});
    },
    shown: () => elements["load-retry"]?.hidden === false,
    stopped: () => elements["load-retry-stopped"]?.hidden === false,
    async press() {
      const press = elements["load-retry-now"]?.onclick;
      if (typeof press !== "function") throw new Error("No button");
      press();
      await settle();
    },
    async fire(name: string, event: unknown = {}) {
      for (const listener of listeners.get(name) ?? []) listener(event);
      await settle();
    },
    async pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (next === undefined) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].run();
        await settle();
      }
      now = end;
    },
  };
}

test("a page that starts leaves nothing behind: no timer, listener, request, write or text", async () => {
  const view = page({ answer: file() });
  expect(view.timers.size).toBe(1);
  await view.fire("DOMContentLoaded");
  view.start();
  expect(view.timers.size).toBe(0);
  expect(view.listening()).toBe(0);
  await view.fire("online");
  await view.fire("visibilitychange");
  await view.fire("error", { target: view.script });
  await view.pass(10 * 60_000);
  expect([...view.asked, ...view.looks]).toEqual([]);
  expect(view.history.writes).toBe(0);
  expect(view.reloads()).toBe(0);
  expect(view.shown()).toBe(false);
});

test("an exception while it is set up leaves no timer that could reload a page that runs", () => {
  const timers: unknown[] = [];
  const armed = () =>
    run(
      {
        addEventListener: () => {
          throw new Error("refused");
        },
      },
      { state: null },
      { href: "https://launchpad.example/" },
      { now: () => 0 },
      () => Promise.reject(new Error("no request")),
      (task: unknown) => timers.push(task),
      () => {},
      { addEventListener: () => {} },
    );
  expect(armed).toThrow("refused");
  expect(timers).toEqual([]);
});

test("a script that did not arrive says so and the page reloads once it can be read", async () => {
  const view = page({ answer: file() });
  await view.fire("error", { target: view.script });
  expect(view.shown()).toBe(true);
  expect(view.reloads()).toBe(0);
  await view.pass(1_000);
  expect(view.asked).toEqual([1_000]);
  expect(view.reloads()).toBe(1);
  expect(view.history.state).toEqual({ lazurioLoadRetry: 1 });
});

test("while nothing or only a starting server answers, it asks after ever longer waits and never reloads", async () => {
  for (const answer of [offline, refused(502), refused(503)]) {
    const view = page({ answer });
    await view.fire("error", { target: view.script });
    await view.pass(5 * 60_000);
    expect(view.asked.slice(0, 7)).toEqual([
      1_000, 3_000, 7_000, 15_000, 31_000, 61_000, 91_000,
    ]);
    expect(view.reloads()).toBe(0);
    // The browser is online again: at once.
    view.answer(file());
    await view.fire("online");
    await view.pass(0);
    expect(view.reloads()).toBe(1);
  }
});

test("the sign-in and a new version's file names are answered by a reload", async () => {
  for (const answer of [
    async () => ({ type: "opaqueredirect", status: 0, ok: false }),
    refused(401),
    refused(404),
  ]) {
    const view = page({ answer });
    await view.fire("error", { target: view.script });
    await view.pass(1_000);
    expect(view.reloads()).toBe(1);
  }
});

test("after three reloads of its own it stops and waits for the person", async () => {
  const third = page({ state: { lazurioLoadRetry: 2 }, answer: file() });
  await third.fire("error", { target: third.script });
  await third.pass(16_000);
  expect(third.asked).toEqual([16_000]);
  expect(third.history.state).toEqual({ lazurioLoadRetry: 3 });

  const view = page({ state: { lazurioLoadRetry: 3 }, answer: file() });
  await view.fire("error", { target: view.script });
  await view.fire("online");
  await view.pass(10 * 60_000);
  expect(view.stopped()).toBe(true);
  expect(view.asked).toEqual([]);
  expect(view.reloads()).toBe(0);
  await view.press();
  await view.pass(0);
  expect(view.stopped()).toBe(false);
  expect(view.reloads()).toBe(1);

  // Silence after the third reload: asked, but not reloaded a fourth time.
  const silent = page({ state: { lazurioLoadRetry: 3 }, answer: file() });
  await silent.pass(10 * 60_000);
  expect(silent.asked).toEqual([25_000]);
  expect(silent.reloads()).toBe(0);
  expect(silent.stopped()).toBe(true);
});

test("a slow page is never reloaded: it starts before the question is answered", async () => {
  const fast = page({ answer: file() });
  await fast.pass(14_000);
  fast.start();
  await fast.pass(60_000);
  expect(fast.asked).toEqual([]);

  const slow = page({ answer: file() });
  await slow.pass(16_000);
  expect(slow.asked).toEqual([]);
  expect(slow.shown()).toBe(true);
  slow.start();
  expect(slow.shown()).toBe(false);
  await slow.pass(60_000);
  expect(slow.reloads()).toBe(0);
});

test("a script lost right after the network answered is asked for without a wait", async () => {
  const view = page({ answer: file() });
  await view.pass(16_000);
  expect(view.looks).toEqual([15_000, 15_000]);
  await view.fire("error", { target: view.script });
  await view.pass(0);
  expect(view.asked).toEqual([16_000]);
  expect(view.reloads()).toBe(1);
});

test("a wait without any answer or error is broken off and asked again", async () => {
  const view = page({ answer: () => new Promise(() => {}) });
  await view.pass(40_000);
  // It only looks, on a connection of its own, while nothing answers.
  expect(view.looks).toEqual([15_000, 26_000, 37_000]);
  expect(view.asked).toEqual([]);
  expect(view.reloads()).toBe(0);
  view.answer(file());
  await view.pass(30_000);
  expect(view.reloads()).toBe(1);
});

test("a script cut on its way and a page cut on its way count too, another script's error does not", async () => {
  const cut = page({ answer: file() });
  await cut.fire("error", {
    target: null,
    error: new SyntaxError("Unexpected end of input"),
    filename: "chrome-extension://other/content.js",
  });
  await cut.fire("error", {
    target: null,
    error: new Error("its own"),
    filename: cut.script.src,
  });
  expect(cut.shown()).toBe(false);
  await cut.fire("error", {
    target: null,
    error: new SyntaxError("Unexpected end of input"),
    filename: cut.script.src,
  });
  expect(cut.shown()).toBe(true);

  const page1 = page({ answer: file(), whole: false });
  await page1.fire("DOMContentLoaded");
  await page1.pass(1_000);
  expect(page1.reloads()).toBe(1);
  // Its script may start and leave the page broken.
  const started = page({ answer: file(), whole: false });
  await started.fire("DOMContentLoaded");
  started.start();
  await started.pass(1_000);
  expect(started.reloads()).toBe(1);
  const whole = page({ answer: file() });
  await whole.fire("DOMContentLoaded");
  expect(whole.shown()).toBe(false);
});

test("a tab in the background asks when it is shown", async () => {
  const view = page({ answer: file() });
  view.document.hidden = true;
  await view.fire("error", { target: view.script });
  await view.pass(60_000);
  expect(view.asked).toEqual([]);
  view.document.hidden = false;
  await view.fire("visibilitychange");
  await view.pass(0);
  expect(view.reloads()).toBe(1);
});
