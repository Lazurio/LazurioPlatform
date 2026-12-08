import { afterEach, expect, test } from "bun:test";
import { createBuddyDialog } from "../src/launchpad/buddy-dialog";
import type {
  BuddyReading,
  PersonaSaveResult,
} from "../src/launchpad/buddy-view";
import { messages } from "../src/launchpad/messages";
import { FakeNode } from "./fixtures/fake-dialog-dom";

// "Seznamte se s Buddym" for Buddy GEN4 (decision F65, plan LZD-0033), on the
// small stand-in for the page's DOM. Buddy GEN3's sign-in screen went with
// him (plan LZD-0033 R9).

const hadDocument = "document" in globalThis;
const original = globalThis.document;
afterEach(() => {
  if (hadDocument) globalThis.document = original;
  else Reflect.deleteProperty(globalThis, "document");
});

const cs = messages("cs");
const en = messages("en");

test("Buddy GEN4's meeting whose names did not reach him stays open and says so, instead of greeting", async () => {
  const byId = new Map<string, FakeNode>();
  const node = (selector: string) => {
    let found = byId.get(selector);
    if (found === undefined) {
      found = new FakeNode(selector === "#buddy-meet" ? "dialog" : "div");
      byId.set(selector, found);
    }
    return found;
  };
  globalThis.document = {
    // The page here carries no strip of his waving figure.
    querySelector: (selector: string) =>
      selector.startsWith("#buddy-wave-pictures") ? null : node(selector),
    createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_space: string, tag: string) => new FakeNode(tag),
  } as unknown as Document;
  const finished: string[] = [];
  const saves: boolean[] = [];
  const persona = {
    buddyName: "Bertík",
    address: "vy" as const,
    user: { nominative: "Alena", accusative: "Alenu", dative: "Aleně" },
    confirmed: false,
    revision: "a".repeat(64),
    pending: false,
  };
  const dialog = createBuddyDialog({
    // English asks no ty or vy, so the unconfirmed names are ready as they are.
    copy: () => en,
    locale: () => "en",
    facts: () => ({
      reading: {
        state: "works",
        signIn: "not-needed",
        persona,
      } as BuddyReading,
    }),
    avatar: () => null,
    // ~/Buddy refused the write: the names are saved, not brought to him.
    save: async (_draft, confirm) => {
      saves.push(confirm);
      return { kind: "saved", pending: true, unapplied: true };
    },
    apps: () => ({ apps: [], automate: "Automate" }),
    spotlight: () => undefined,
    finished: () => finished.push("finished"),
    closed: () => undefined,
  });
  dialog.open("introduce");
  const meet = node("#buddy-meet");
  const navButton = (label: string) =>
    [...node("#buddy-meet-nav").walk()].find(
      (child) => child.tagName === "button" && child.textContent === label,
    );
  for (
    let beat = 0;
    beat < 20 && navButton(en.buddyContinue) === undefined;
    beat += 1
  )
    navButton(en.buddyBeatNext)?.click();
  const confirm = navButton(en.buddyContinue);
  expect(confirm).toBeDefined();
  expect(confirm?.disabled).toBe(false);
  confirm?.click();
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(saves).toEqual([true]);
  expect(meet.open).toBe(true);
  expect(finished).toEqual([]);
  const texts = [...node("#buddy-meet-body").walk()].map(
    (child) => child.textContent,
  );
  expect(texts).toContain(en.buddyNotApplied);
});

test("Buddy GEN4's introduction as a tour plays his beats alone, links his recorded address on the phone beat and ends in his window", () => {
  const byId = new Map<string, FakeNode>();
  const node = (selector: string) => {
    let found = byId.get(selector);
    if (found === undefined) {
      found = new FakeNode(selector === "#buddy-meet" ? "dialog" : "div");
      byId.set(selector, found);
    }
    return found;
  };
  globalThis.document = {
    querySelector: (selector: string) =>
      selector.startsWith("#buddy-wave-pictures") ? null : node(selector),
    createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_space: string, tag: string) => new FakeNode(tag),
  } as unknown as Document;
  const events: string[] = [];
  const spotlights: boolean[] = [];
  const dialog = createBuddyDialog({
    copy: () => cs,
    locale: () => "cs",
    facts: () => ({
      reading: {
        state: "works",
        signIn: "not-needed",
        persona: {
          buddyName: "Buddy",
          address: "ty",
          user: { nominative: "Alena", accusative: "Alenu", dative: "Aleně" },
          confirmed: true,
          revision: "a".repeat(64),
          pending: false,
        },
      } as BuddyReading,
    }),
    avatar: () => null,
    save: async () => ({ kind: "saved" }) as unknown as PersonaSaveResult,
    apps: () => ({ apps: ["Chat", "Aplikace"], automate: "Automatizace" }),
    spotlight: (on) => spotlights.push(on),
    finished: () => events.push("finished"),
    closed: () => undefined,
    buddyHost: () => "buddy.alena.example.test",
    buddyOrigin: () => "https://buddy.alena.example.test",
  });
  dialog.open("introduce", "tour");
  expect(events).toEqual([]);
  const navButton = (label: string) =>
    [...node("#buddy-meet-nav").walk()].find(
      (child) => child.tagName === "button" && child.textContent === label,
    );
  const beats: string[] = [];
  let phoneLink: (FakeNode & { href?: string; target?: string }) | undefined;
  for (let n = 0; n < 10; n += 1) {
    const stage = [...node("#buddy-meet-body").walk()].find(
      (child) => child.dataset?.beat !== undefined,
    );
    beats.push(String(stage?.dataset.beat));
    if (stage?.dataset.beat === "phone")
      phoneLink = [...stage.walk()].find((child) => child.tagName === "a");
    const next = navButton(cs.buddyBeatNext);
    if (next === undefined) break;
    next.click();
  }
  expect(beats).toEqual([
    "hello",
    "chats",
    "does",
    "place",
    "memory",
    "signs",
    "phone",
  ]);
  // His address opens his recorded origin in a new tab; nothing composes it.
  expect(phoneLink?.href).toBe("https://buddy.alena.example.test");
  expect(phoneLink?.target).toBe("_blank");
  // No questions in a tour: the last beat opens his window.
  expect(navButton(cs.buddyContinue)).toBeUndefined();
  // His launcher rose while his signs showed, and is let back on the phone beat.
  expect(spotlights).toContain(true);
  expect(spotlights.at(-1)).toBe(false);
  navButton(cs.buddyTourOpen)?.click();
  expect(events).toEqual(["finished"]);
});

test("his signs beat: Zapnout oznámení asks right in the click and the row then says they are on and how to turn them off", async () => {
  const byId = new Map<string, FakeNode>();
  const node = (selector: string) => {
    let found = byId.get(selector);
    if (found === undefined) {
      found = new FakeNode(selector === "#buddy-meet" ? "dialog" : "div");
      byId.set(selector, found);
    }
    return found;
  };
  globalThis.document = {
    querySelector: (selector: string) =>
      selector.startsWith("#buddy-wave-pictures") ? null : node(selector),
    createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_space: string, tag: string) => new FakeNode(tag),
  } as unknown as Document;
  let state: "on" | "off" = "off";
  const asked: string[] = [];
  const dialog = createBuddyDialog({
    copy: () => cs,
    locale: () => "cs",
    facts: () => ({
      reading: {
        state: "works",
        signIn: "not-needed",
        persona: {
          buddyName: "Buddy",
          address: "vy",
          user: { nominative: "Bob", accusative: "Boba", dative: "Bobovi" },
          confirmed: true,
          revision: "a".repeat(64),
          pending: false,
        },
      } as BuddyReading,
    }),
    avatar: () => null,
    save: async () => ({ kind: "saved" }) as unknown as PersonaSaveResult,
    apps: () => ({ apps: ["Chat"], automate: "Automatizace" }),
    spotlight: () => undefined,
    finished: () => undefined,
    closed: () => undefined,
    notices: {
      state: async () => state,
      enable: async () => {
        asked.push("asked");
        state = "on";
        return state;
      },
    },
  });
  dialog.open("introduce", "tour");
  const navButton = (label: string) =>
    [...node("#buddy-meet-nav").walk()].find(
      (child) => child.tagName === "button" && child.textContent === label,
    );
  for (let n = 0; n < 5; n += 1) navButton(cs.buddyBeatNext)?.click();
  // The state is read first; until then the row shows nothing.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const body = () => [...node("#buddy-meet-body").walk()];
  const turnOn = body().find(
    (child) =>
      child.tagName === "button" && child.textContent === cs.buddyNoticesTurnOn,
  );
  expect(turnOn).toBeDefined();
  expect(body().map((child) => child.textContent)).toContain(
    cs.buddyNoticesHowOff,
  );
  turnOn?.click();
  expect(asked).toEqual(["asked"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const texts = body().map((child) => child.textContent);
  expect(texts).toContain(cs.buddyNoticesAreOn);
  expect(
    body().some(
      (child) =>
        child.tagName === "button" &&
        child.textContent === cs.buddyNoticesTurnOn,
    ),
  ).toBe(false);
});

test("his signs beat with an unreadable choice: no claim that notices are on, and Zapnout oznámení stays after a failed click (review of #1166)", async () => {
  const byId = new Map<string, FakeNode>();
  const node = (selector: string) => {
    let found = byId.get(selector);
    if (found === undefined) {
      found = new FakeNode(selector === "#buddy-meet" ? "dialog" : "div");
      byId.set(selector, found);
    }
    return found;
  };
  globalThis.document = {
    querySelector: (selector: string) =>
      selector.startsWith("#buddy-wave-pictures") ? null : node(selector),
    createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_space: string, tag: string) => new FakeNode(tag),
  } as unknown as Document;
  let enables = 0;
  const dialog = createBuddyDialog({
    copy: () => cs,
    locale: () => "cs",
    facts: () => ({
      reading: {
        state: "works",
        signIn: "not-needed",
        persona: {
          buddyName: "Buddy",
          address: "vy",
          user: { nominative: "Bob", accusative: "Boba", dative: "Bobovi" },
          confirmed: true,
          revision: "a".repeat(64),
          pending: false,
        },
      } as BuddyReading,
    }),
    avatar: () => null,
    save: async () => ({ kind: "saved" }) as unknown as PersonaSaveResult,
    apps: () => ({ apps: ["Chat"], automate: "Automatizace" }),
    spotlight: () => undefined,
    finished: () => undefined,
    closed: () => undefined,
    notices: {
      // The guide's reading of an Environment whose choice does not answer.
      state: async () => "unknown",
      // The first click fails outright, the second saves nothing readable.
      enable: async () => {
        enables += 1;
        if (enables === 1) throw new Error("not saved");
        return "unknown";
      },
    },
  });
  dialog.open("introduce", "tour");
  const navButton = (label: string) =>
    [...node("#buddy-meet-nav").walk()].find(
      (child) => child.tagName === "button" && child.textContent === label,
    );
  for (let n = 0; n < 5; n += 1) navButton(cs.buddyBeatNext)?.click();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
  const body = () => [...node("#buddy-meet-body").walk()];
  const texts = () => body().map((child) => child.textContent);
  const turnOn = () =>
    body().find(
      (child) =>
        child.tagName === "button" &&
        child.textContent === cs.buddyNoticesTurnOn,
    );
  expect(texts()).toContain(cs.buddyNoticesUnknown);
  expect(texts()).not.toContain(cs.buddyNoticesAreOn);
  for (let click = 0; click < 2; click += 1) {
    turnOn()?.click();
    await settle();
    await settle();
    expect(texts()).toContain(cs.buddyNoticesUnknown);
    expect(texts()).not.toContain(cs.buddyNoticesAreOn);
    expect(turnOn()?.disabled).not.toBe(true);
  }
  expect(enables).toBe(2);
});
