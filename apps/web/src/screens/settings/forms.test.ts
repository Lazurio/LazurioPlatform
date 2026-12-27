import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { Profile } from "./profileView";

// The forms over a Launchpad that answers when the test says so, without a
// browser: what they keep is in the module, not in what draws them.

const names = ["window", "document", "sessionStorage", "fetch"] as const;
const before = names.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);
const kept = new Map<string, string>();
const page = new EventTarget();
type Answer = Readonly<{
  path: string;
  body: unknown;
  say: (v: Response) => void;
}>;
let asked: Answer[] = [];
let forms: typeof import("./forms");

beforeAll(async () => {
  const stubs = {
    window: page,
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    },
    fetch: (path: string, init: RequestInit) =>
      new Promise<Response>((say) =>
        asked.push({ path, body: JSON.parse(String(init.body)), say }),
      ),
  };
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: stubs[name],
    });
  // Left by the page before this one.
  kept.set(
    "lazurio.settings.drafts",
    JSON.stringify({ "own:chat": { base: "", text: "left" } }),
  );
  forms = await import("./forms");
});
afterAll(async () => {
  // The registry lets go of the readings first.
  await tick();
  for (const [index, name] of names.entries()) {
    const own = before[index];
    if (own === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, own);
  }
});
beforeEach(() => {
  asked = [];
});

const tick = () => new Promise((done) => setTimeout(done, 5));
const form = (name: string) => appAtomRegistry.get(forms.formsAtom)[name];
const written = () =>
  JSON.parse(kept.get("lazurio.settings.drafts") ?? "{}") as object;
const profile = { revision: 4 } as Profile;
const updated = () => Response.json({ kind: "updated" });
const save = (text: string) =>
  forms.saveForm("own", text, profile, "/api/save", { text });

test("a draft outlives the page, and goes from the browser once it is saved", async () => {
  expect(form("own:chat")?.draft).toEqual({ base: "", text: "left" });
  forms.changeForm("own:chat", (now) => ({ ...now, draft: undefined }));
  expect(written()).toEqual({});
  forms.changeForm("own", () => ({ draft: { base: "a", text: "c" } }));
  expect(written()).toEqual({ own: { base: "a", text: "c" } });
});

test("a slow save goes on without its form and leaves a newer text alone", async () => {
  forms.changeForm("own", () => ({ draft: { base: "a", text: "c" } }));
  const done = save("c");
  expect(asked).toMatchObject([
    { path: "/api/save", body: { text: "c", expectedRevision: 4 } },
  ]);
  // Nothing of it is in what draws the form: whoever comes back sees it.
  forms.quiet();
  expect(form("own")?.sending).toBe("c");
  // One change at a time.
  await forms.saveForm("locale", "en", profile, "/api/save", {});
  expect(asked).toHaveLength(1);
  // Written in another frame meanwhile.
  kept.set(
    "lazurio.settings.drafts",
    JSON.stringify({ own: { base: "a", text: "d" } }),
  );
  page.dispatchEvent(
    Object.assign(new Event("storage"), { key: "lazurio.settings.drafts" }),
  );
  asked[0]?.say(updated());
  await tick();
  asked[1]?.say(new Response(null, { status: 500 }));
  await done;
  expect(form("own")).toMatchObject({
    draft: { base: "c", text: "d" },
    said: { value: "c", refused: null },
    taken: { value: "c", over: profile },
  });
  expect(form("own")?.sending).toBeUndefined();
});

test("a browser that keeps nothing takes nothing from the form", () => {
  const { sessionStorage } = globalThis;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => {
      throw new Error("blocked");
    },
  });
  try {
    forms.changeForm("own", () => ({ draft: { base: "a", text: "b" } }));
    expect(form("own")?.draft?.text).toBe("b");
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      writable: true,
      value: sessionStorage,
    });
  }
});
