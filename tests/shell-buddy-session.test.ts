import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import type { Store } from "../src/shell/account";
import {
  type BuddySessionSeams,
  buddySessionBounce,
  buddySessionBounceKey,
  buddySessionBounceMs,
  buddySessionPath,
  checkBuddySession,
  parseBuddySession,
} from "../src/shell/buddy-session";

// F60's addendum of 2026-12-10 (A10): a person signed in to Lazurio who opens
// a Module's page straight from a link gets Buddy without first opening the
// Osobní Prostředí's Launchpad. Example names only.

const buddy = "https://buddy.ada.lazurio.io";
const page = "https://notes.vm-01.example.lazurio.io/items/42";
const start = "https://ada.lazurio.io/oauth2/start";

function memory(): Store & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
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
  answer: unknown | Error,
  extra: Partial<BuddySessionSeams> = {},
): BuddySessionSeams & { went: string[]; asked: string[] } {
  const went: string[] = [];
  const asked: string[] = [];
  return {
    went,
    asked,
    origin: buddy,
    href: page,
    topLevel: true,
    interacted: () => false,
    fetch: async (url, init) => {
      asked.push(`${url} ${init.credentials}`);
      if (answer instanceof Error) throw answer;
      return Response.json(answer);
    },
    session: memory(),
    now: () => 1_000_000,
    go: (url) => went.push(url),
    ...extra,
  };
}

test("the gateway's answer: signed in, or not with the sign-in start of Buddy's own Osobní Prostředí exactly", () => {
  expect(parseBuddySession({ signedIn: true }, buddy)).toEqual({
    signedIn: true,
  });
  expect(parseBuddySession({ signedIn: false, signIn: start }, buddy)).toEqual({
    signedIn: false,
    signIn: start,
  });
  expect(
    parseBuddySession(
      { signedIn: false, signIn: "https://ada.lazurio.io/oauth2/sign_in" },
      buddy,
    )?.signedIn,
  ).toBe(false);
  for (const signIn of [
    "https://evil.example/oauth2/start",
    "https://bob.lazurio.io/oauth2/start",
    "https://ada.lazurio.io/oauth2/start?rd=https://evil.example",
    "http://ada.lazurio.io/oauth2/start",
    "https://ada.lazurio.io/elsewhere",
  ])
    expect(parseBuddySession({ signedIn: false, signIn }, buddy)).toBeNull();
  for (const data of [null, [], "yes", { signedIn: "no" }, { signedIn: false }])
    expect(parseBuddySession(data, buddy)).toBeNull();
});

test("without a session there, the page goes once through the sign-in and back to itself", async () => {
  const seams = seamsOf({ signedIn: false, signIn: start });
  expect(await checkBuddySession(seams)).toBe("bounced");
  expect(seams.asked).toEqual([`${buddy}${buddySessionPath} include`]);
  expect(seams.went).toEqual([buddySessionBounce(start, page)]);
  expect(seams.went[0]).toBe(`${start}?rd=${encodeURIComponent(page)}`);
  // The tab remembers it: not again within the bound, again after it.
  expect(seams.session?.getItem(buddySessionBounceKey)).toBe("1000000");
  expect(await checkBuddySession(seams)).toBe("not-now");
  expect(seams.went).toHaveLength(1);
  const later = seamsOf(
    { signedIn: false, signIn: start },
    {
      session: seams.session,
      now: () => 1_000_000 + buddySessionBounceMs,
    },
  );
  expect(await checkBuddySession(later)).toBe("bounced");
});

test("signed in, unreachable (no tailnet), an invalid answer: nothing happens", async () => {
  for (const [answer, outcome] of [
    [{ signedIn: true }, "signed-in"],
    [new TypeError("Failed to fetch"), "unreachable"],
    [{ signedIn: false, signIn: "https://evil.example/" }, "invalid"],
  ] as const) {
    const seams = seamsOf(answer);
    expect(await checkBuddySession(seams)).toBe(outcome);
    expect(seams.went).toEqual([]);
  }
  // A refusal of the read itself.
  const refused = seamsOf(null, {
    fetch: async () => new Response("no", { status: 401 }),
  });
  expect(await checkBuddySession(refused)).toBe("unreachable");
  expect(refused.went).toEqual([]);
});

test("never in a frame, after the person typed or clicked, without the tab's memory, or off https on lazurio.io", async () => {
  const answer = { signedIn: false, signIn: start };
  for (const extra of [
    { topLevel: false },
    { interacted: () => true },
    { session: null },
    { href: "http://notes.vm-01.example.lazurio.io/" },
    { href: "https://sales.example.lazurio.app/" },
    { href: "https://lazurio.io.evil.example/" },
    {
      session: {
        getItem: () => null,
        setItem: () => {
          throw new Error("full");
        },
        removeItem: () => undefined,
      },
    },
  ] satisfies Partial<BuddySessionSeams>[]) {
    const seams = seamsOf(answer, extra);
    expect(await checkBuddySession(seams)).toBe("not-now");
    expect(seams.went).toEqual([]);
  }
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
});
