import { expect, test } from "bun:test";
import { createUpdateNotice } from "../src/launchpad/update-notice";

class Button extends EventTarget {
  disabled = false;
  click() {
    this.dispatchEvent(new Event("click"));
  }
}

function preferences() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

function fixture(storage?: typeof preferences) {
  const stored = preferences();
  const panel = { hidden: true };
  const update = new Button();
  const later = new Button();
  const applied: string[] = [];
  const notice = createUpdateNotice({
    panel,
    update,
    later,
    storage: storage ?? (() => stored),
    apply: (version) => applied.push(version),
  });
  return { panel, notice, later, update, applied };
}

test("Later dismisses this version across reloads, a new version can appear", () => {
  const storage = preferences();
  const first = fixture(() => storage);
  first.notice.show("1.2.3", true);
  expect(first.panel.hidden).toBe(false);
  expect(first.applied).toEqual([]);

  first.later.click();
  expect(first.panel.hidden).toBe(true);
  first.notice.show("1.2.3", true);
  expect(first.panel.hidden).toBe(true);

  const reopened = fixture(() => storage);
  reopened.notice.show("1.2.3", true);
  expect(reopened.panel.hidden).toBe(true);
  reopened.notice.show("1.2.4", true);
  expect(reopened.panel.hidden).toBe(false);
});

test("checking pauses the visible action, a click applies the displayed version once", () => {
  const { notice, panel, applied, update } = fixture();
  notice.show("1.2.3", false);
  expect(panel.hidden).toBe(true);
  notice.show("1.2.3", true);
  expect(panel.hidden).toBe(false);

  notice.show("1.2.3", false);
  expect(panel.hidden).toBe(false);
  expect(update.disabled).toBe(true);
  update.click();
  expect(applied).toEqual([]);

  notice.show("1.2.3", true);
  update.click();
  update.click();
  expect(applied).toEqual(["1.2.3"]);
  expect(panel.hidden).toBe(true);
});

test("leaving Apps or losing the offer removes the card and its action", () => {
  const { notice, panel, applied, update } = fixture();
  notice.show("1.2.3", true);
  expect(panel.hidden).toBe(false);
  notice.show(null, false);
  expect(panel.hidden).toBe(true);
  update.click();
  expect(applied).toEqual([]);
  notice.show("1.2.3", true);
  expect(panel.hidden).toBe(true);
});

test("storage denial suppresses the extra card without applying anything", () => {
  const denied = () => {
    throw new Error("storage denied");
  };
  for (const storage of [
    denied,
    () => ({ getItem: () => null, setItem: denied }),
  ]) {
    const { notice, panel, update, applied } = fixture(storage);
    notice.show("1.2.3", true);
    expect(panel.hidden).toBe(true);
    update.click();
    expect(applied).toEqual([]);
  }
});
