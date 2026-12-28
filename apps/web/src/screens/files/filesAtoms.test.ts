import { afterEach, beforeEach, expect, jest, spyOn, test } from "bun:test";
import { leftAtom, placeAtom } from "~/host/host";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { folderAtom, listedFileAtom, shownFolderAtom } from "./filesAtoms";
import { keepReading } from "./readingAgain";

const file = {
  name: "a.txt",
  kind: "file",
  size: 1,
  modifiedAt: "2026-10-02T08:30:00.000Z",
};
const listing = (at: string, ...entries: unknown[]) =>
  Response.json({ path: at, entries });
const refusal = (error: string, status: number) =>
  Response.json({ error }, { status });

/** What the next reading hears; an error is a connection that broke. */
let answer: () => Response;
let asked: ReturnType<typeof spyOn>;
let ends: (() => void)[] = [];
beforeEach(() => {
  asked = spyOn(globalThis, "fetch").mockImplementation((async () =>
    answer()) as unknown as typeof fetch);
});
afterEach(() => {
  for (const end of ends) end();
  ends = [];
  asked.mockRestore();
  appAtomRegistry.set(leftAtom, false);
  appAtomRegistry.set(placeAtom, null);
});

const settled = async () => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};
const shown = () => {
  const read = appAtomRegistry.get(shownFolderAtom);
  return read && [read.at, read.state.kind, read.failed ?? false];
};
async function opens(at: string) {
  ends.push(appAtomRegistry.mount(shownFolderAtom));
  appAtomRegistry.set(placeAtom, at);
  await settled();
}
async function readsAgain(at: string, next: () => Response) {
  answer = next;
  appAtomRegistry.refresh(folderAtom(at));
  await settled();
  return shown();
}
const dropped = () => {
  throw new TypeError("Failed to fetch");
};

test("a list stays when reading it again brings no answer, and says so until one comes", async () => {
  answer = () => listing("kept", file);
  await opens("kept");
  const beside = listedFileAtom("kept/a.txt");
  ends.push(appAtomRegistry.mount(beside));
  expect(shown()).toEqual(["kept", "loaded", false]);

  for (const none of [
    dropped,
    () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    () => refusal("internal", 500),
    () => Response.json({ something: "else" }),
  ]) {
    expect(await readsAgain("kept", none)).toEqual(["kept", "loaded", true]);
    expect(appAtomRegistry.get(beside)?.name).toBe("a.txt");
  }
  expect(await readsAgain("kept", () => listing("kept"))).toEqual([
    "kept",
    "loaded",
    false,
  ]);
  expect(appAtomRegistry.get(beside)).toBeUndefined();
});

test("a refusal takes the list away, and an error after it does not bring it back", async () => {
  answer = () => listing("lost", file);
  await opens("lost");
  for (const [error, status, kind] of [
    ["not-found", 404, "missing"],
    ["documents-unavailable", 503, "unavailable"],
    ["forbidden", 403, "failed"],
  ] as const) {
    expect(await readsAgain("lost", () => refusal(error, status))).toEqual([
      "lost",
      kind,
      false,
    ]);
    expect(await readsAgain("lost", dropped)).toEqual(["lost", "failed", true]);
    await readsAgain("lost", () => listing("lost", file));
  }
});

for (const [status, body] of [
  [403, '{"error":'],
  [404, ""],
] as const) {
  test(`an unreadable ${status} clears the list even if the next read fails`, async () => {
    const at = `refused-${status}`;
    answer = () => listing(at, file);
    await opens(at);
    const beside = listedFileAtom(`${at}/a.txt`);
    ends.push(appAtomRegistry.mount(beside));
    expect(appAtomRegistry.get(beside)?.name).toBe("a.txt");

    const denied = () =>
      new Response(body, {
        status,
        headers: { "Content-Type": "application/json" },
      });
    expect(await readsAgain(at, denied)).toEqual([at, "failed", false]);
    expect(appAtomRegistry.get(beside)).toBeUndefined();
    expect(await readsAgain(at, dropped)).toEqual([at, "failed", true]);
    expect(appAtomRegistry.get(beside)).toBeUndefined();
  });
}

test("who is turned away sees no list any more", async () => {
  const realWindow = globalThis.window;
  Object.assign(globalThis, { window: { parent: { postMessage() {} } } });
  try {
    for (const away of [
      () => new Response("sign in", { status: 401 }),
      () => new Response("<h1>No access</h1>", { status: 403 }),
    ]) {
      answer = () => listing("away", file);
      await opens("away");
      await readsAgain("away", () => listing("away", file));
      expect(shown()).toEqual(["away", "loaded", false]);
      expect(await readsAgain("away", away)).toEqual(["away", "failed", false]);
      appAtomRegistry.set(leftAtom, false);
    }
  } finally {
    Object.assign(globalThis, { window: realWindow });
  }
});

test("a folder that was not read is read again by itself, ever less often and not without end", async () => {
  const real = { window: globalThis.window, document: globalThis.document };
  const page = Object.assign(new EventTarget(), { hidden: false });
  const browser = new EventTarget();
  Object.assign(globalThis, { window: browser, document: page });
  jest.useFakeTimers();
  let stop = () => {};
  try {
    answer = dropped;
    await opens("again");
    expect(shown()).toEqual(["again", "failed", true]);
    const during = async (seconds: number) => {
      asked.mockClear();
      for (let second = 0; second < seconds; second += 1) {
        jest.advanceTimersByTime(1_000);
        await settled();
      }
      return asked.mock.calls.length;
    };
    stop = keepReading("again");
    expect(await during(1)).toBe(0);
    expect(await during(29)).toBe(4);
    expect(await during(270)).toBe(5);
    expect(await during(3_600)).toBe(0);

    // Back online: at once, and then as at first.
    asked.mockClear();
    browser.dispatchEvent(new Event("online"));
    // A second signal must not interrupt the read in progress.
    browser.dispatchEvent(new Event("online"));
    await settled();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await during(6)).toBe(2);

    // Nobody looks; then somebody does.
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    asked.mockClear();
    browser.dispatchEvent(new Event("online"));
    await settled();
    expect(asked).toHaveBeenCalledTimes(0);
    expect(await during(600)).toBe(0);
    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    answer = () => listing("again", file);
    expect(await during(2)).toBe(1);
    expect(shown()).toEqual(["again", "loaded", false]);

    stop();
    expect(await during(600)).toBe(0);
    browser.dispatchEvent(new Event("online"));
    expect(asked).toHaveBeenCalledTimes(0);
  } finally {
    stop();
    jest.useRealTimers();
    Object.assign(globalThis, real);
  }
});
