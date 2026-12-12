// A page for tests/shell-buddy-session-browser.test.ts: the session check of
// F60's addendum of 2026-12-10 (A10, variant d) with the browser's own
// `fetch`, as if on a Module's page. The test decides in the browser what
// Buddy's origin answers; navigation is recorded, not made.
import { checkBuddySession } from "../../src/shell/buddy-session";

const items = new Map<string, string>();
const went: string[] = [];

Object.assign(window, {
  sessionTest: {
    async run() {
      const outcome = await checkBuddySession({
        origin: "https://buddy.example.lazurio.io",
        href: "https://notes.vm-01.example.lazurio.io/items/42",
        topLevel: window.top === window,
        interacted: () => false,
        fetch: (url, init) => fetch(url, init),
        memory: {
          getItem: (key) => items.get(key) ?? null,
          setItem: (key, value) => {
            items.set(key, value);
          },
          removeItem: (key) => {
            items.delete(key);
          },
        },
        now: () => Date.now(),
        go: (url) => went.push(url),
      });
      items.clear();
      return { outcome, went: went.splice(0) };
    },
  },
});
