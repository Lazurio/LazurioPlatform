// A late shell for tests/shell-buddy-session-browser.test.ts: the test loads
// it only after the person may have typed, as a deferred shell script starts
// after the page. As elements.ts does, it starts listening for input, shows
// Buddy's picture and, when the picture fails, checks his session with
// `personActed`. Navigation is recorded, not made.
import { checkBuddySession, personActed } from "../../src/shell/buddy-session";

let sawInput = false;
for (const type of ["pointerdown", "keydown"] as const)
  document.addEventListener(
    type,
    () => {
      sawInput = true;
    },
    { capture: true, once: true },
  );

const origin = "https://buddy.example.lazurio.io";
const items = new Map<string, string>();
const result: { outcome?: string; went: string[] } = { went: [] };
Object.assign(window, { lateShell: result });

const picture = new Image();
picture.addEventListener("error", () => {
  void checkBuddySession({
    origin,
    href: "https://notes.vm-01.example.lazurio.io/items/42",
    topLevel: window.top === window,
    interacted: () => personActed(document, navigator, sawInput),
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
    go: (url) => result.went.push(url),
  }).then((outcome) => {
    result.outcome = outcome;
  });
});
picture.src = `${origin}/assets/avatar.webp`;
