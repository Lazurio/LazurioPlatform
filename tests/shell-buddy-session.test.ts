import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import type { Store } from "../src/shell/account";
import {
  type BuddySessionSeams,
  buddyReachPath,
  buddySessionBounce,
  buddySessionBounceKey,
  buddySessionBounceMs,
  buddySignInOf,
  checkBuddySession,
  personActed,
} from "../src/shell/buddy-session";

// F60's addendum of 2026-12-10 (A10, variant d): a person signed in to
// Lazurio who opens a Module's page straight from a link gets Buddy without
// first opening the Osobní Prostředí's Launchpad. Example names only.

const buddy = "https://buddy.ada.lazurio.io";
const page = "https://notes.vm-01.example.lazurio.io/items/42";
const start = "https://ada.lazurio.io/oauth2/start";

function memory(): Store {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

function seamsOf(
  reachable: boolean,
  extra: Partial<BuddySessionSeams> = {},
): BuddySessionSeams & { went: string[]; asked: RequestInit[] } {
  const went: string[] = [];
  const asked: RequestInit[] = [];
  return {
    went,
    asked,
    origin: buddy,
    href: page,
    topLevel: true,
    interacted: () => false,
    fetch: async (url, init) => {
      expect(url).toBe(`${buddy}${buddyReachPath}`);
      asked.push(init);
      if (!reachable) throw new TypeError("Failed to fetch");
      // What a no-cors request gets for any answer, a 401 included.
      return new Response(null, { status: 200 });
    },
    memory: memory(),
    now: () => 1_000_000,
    go: (url) => went.push(url),
    ...extra,
  };
}

test("the sign-in start is Buddy's own Osobní Prostředí's, and only for Buddy's origin", () => {
  expect(buddySignInOf(buddy)).toBe(start);
  for (const origin of [
    "https://ada.lazurio.io",
    "https://buddy.ada.lazurio.io/",
    "http://buddy.ada.lazurio.io",
    "https://buddy.ada.lazurio.io.evil.example",
    "https://buddy.ada.example.lazurio.io",
  ])
    expect(buddySignInOf(origin)).toBeNull();
});

test("reachable, the page goes once through the sign-in and back to itself", async () => {
  const seams = seamsOf(true);
  expect(await checkBuddySession(seams)).toBe("bounced");
  expect(seams.went).toEqual([buddySessionBounce(start, page)]);
  expect(seams.went[0]).toBe(`${start}?rd=${encodeURIComponent(page)}`);
  // The probe reads nothing: no cookie goes and no answer can be read.
  expect(seams.asked).toHaveLength(1);
  expect(seams.asked[0]).toMatchObject({
    mode: "no-cors",
    credentials: "omit",
    cache: "no-store",
  });
  // The site remembers it: not again within the bound, again after it.
  expect(seams.memory?.getItem(buddySessionBounceKey)).toBe("1000000");
  expect(await checkBuddySession(seams)).toBe("not-now");
  expect(seams.went).toHaveLength(1);
  const later = seamsOf(true, {
    memory: seams.memory,
    now: () => 1_000_000 + buddySessionBounceMs,
  });
  expect(await checkBuddySession(later)).toBe("bounced");
});

test("unreachable (no tailnet), nothing happens and nothing is remembered", async () => {
  const seams = seamsOf(false);
  expect(await checkBuddySession(seams)).toBe("unreachable");
  expect(seams.went).toEqual([]);
  expect(seams.memory?.getItem(buddySessionBounceKey)).toBeNull();
});

test("never in a frame, after the person typed or clicked, without the site's memory, off https on lazurio.io, or for another origin", async () => {
  for (const extra of [
    { topLevel: false },
    { interacted: () => true },
    { memory: null },
    { href: "http://notes.vm-01.example.lazurio.io/" },
    { href: "https://sales.example.lazurio.app/" },
    { href: "https://lazurio.io.evil.example/" },
    { origin: "https://evil.example" },
    {
      memory: {
        getItem: () => null,
        setItem: () => {
          throw new Error("full");
        },
        removeItem: () => undefined,
      },
    },
  ] satisfies Partial<BuddySessionSeams>[]) {
    const seams = seamsOf(true, extra);
    expect(await checkBuddySession(seams)).toBe("not-now");
    expect(seams.went).toEqual([]);
  }
});

test("the person acted: input seen, the browser's user activation, no such record, or anything but the page focused", () => {
  const body = {};
  const root = {};
  const page = (focused: object | null) =>
    ({ activeElement: focused, body, documentElement: root }) as never;
  const fresh = { userActivation: { hasBeenActive: false } };
  expect(personActed(page(body), fresh, false)).toBe(false);
  expect(personActed(page(null), fresh, false)).toBe(false);
  expect(personActed(page(root), fresh, false)).toBe(false);
  expect(personActed(page(body), fresh, true)).toBe(true);
  expect(
    personActed(page(body), { userActivation: { hasBeenActive: true } }, false),
  ).toBe(true);
  expect(personActed(page(body), {}, false)).toBe(true);
  // A field, or a frame such as Nová karta's address, has the focus.
  expect(personActed(page({}), fresh, false)).toBe(true);
});

test("the element asks once, when his picture did not load as the page came up, and not before the meeting", async () => {
  const elements = await readFile("src/shell/elements.ts", "utf8");
  expect(elements).toContain(
    "if (!ok && probe === undefined) this.checkSession();",
  );
  expect(elements).toContain(
    "if (this.bubble?.model()?.meeting != null) return;",
  );
  expect(elements).toContain("topLevel: window.top === window,");
  expect(elements).toContain("memory: browserStore(),");
  expect(elements).toContain(
    "interacted: () => personActed(document, navigator, pageInteracted),",
  );
});
