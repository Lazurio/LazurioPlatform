import { afterEach, beforeEach, expect, test } from "bun:test";
import { watchReturn } from "./connectionsAtoms";

// The page as far as the watch sees it: its events, and the link under one.
class Link {
  constructor(readonly target: string) {}
  closest() {
    return this;
  }
}
const place = new Link("");
const ownTab = new Link("_blank");
const page = globalThis as unknown as Record<string, unknown>;
const names = ["document", "window", "Element"] as const;
let before: unknown[];
let seen: { visibilityState: string; dispatchEvent: (event: Event) => boolean };
let returns: number;
let stop: () => void;

beforeEach(() => {
  before = names.map((name) => page[name]);
  seen = Object.assign(new EventTarget(), { visibilityState: "visible" });
  page.document = seen;
  page.window = new EventTarget();
  page.Element = Link;
  returns = 0;
  stop = watchReturn(() => {
    returns += 1;
  });
});
afterEach(() => {
  stop();
  for (const [index, name] of names.entries()) page[name] = before[index];
});

function click(link: Link, type = "click", keys: object = {}) {
  const event = Object.assign(new Event(type), keys);
  Object.defineProperty(event, "target", { value: link });
  seen.dispatchEvent(event);
}
/** To the other tab and back, as the browser reports it. */
function away() {
  for (const state of ["hidden", "visible"]) {
    seen.visibilityState = state;
    seen.dispatchEvent(new Event("visibilitychange"));
  }
  (page.window as EventTarget).dispatchEvent(new Event("focus"));
}

test("the person's return from a tab this screen opened is told once", () => {
  for (const [told, link, type, keys] of [
    [1, ownTab, "click", {}],
    [1, ownTab, "auxclick", {}],
    // A place of the screen opens a tab only with another button or a key.
    [0, place, "click", {}],
    [1, place, "auxclick", {}],
    [1, place, "click", { metaKey: true }],
    [1, place, "click", { ctrlKey: true }],
    [1, place, "click", { shiftKey: true }],
  ] as const) {
    returns = 0;
    click(link, type, keys);
    away();
    away();
    expect(returns).toBe(told);
  }
});
