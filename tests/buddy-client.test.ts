import { expect, test } from "bun:test";
import type { BuddyPersonaShown } from "../src/buddy/persona-save";
import {
  type BuddyTimers,
  type BuddyTransport,
  buddyPendingReadMs,
  buddyReadAttempts,
  createBuddyClient,
} from "../src/launchpad/buddy-client";
import { buddyRoutePaths } from "../src/launchpad/buddy-paths";
import { buddyRoutePaths as serverPaths } from "../src/launchpad/buddy-routes";
import { draftOf, withYourName } from "../src/launchpad/buddy-view";

// Decision F65 in the page (buddy-client.ts): Buddy's reading and a change of
// his persona, over the routes of F63 and F65. Buddy GEN3's sign-in went
// with him (plan LZD-0033 R9).

const revision = "c".repeat(64);

const persona = (
  overrides: Partial<BuddyPersonaShown> = {},
): BuddyPersonaShown => ({
  buddyName: "Buddy",
  address: "vy",
  user: { nominative: "Bob", accusative: "Boba", dative: "Bobovi" },
  confirmed: false,
  revision,
  pending: false,
  ...overrides,
});
const answer = (overrides: Record<string, unknown> = {}) => ({
  kind: "buddy",
  state: "works",
  signIn: { state: "not-needed" },
  locale: "cs",
  persona: persona(),
  ...overrides,
});
type Reply = Readonly<{ ok: boolean; value: unknown }>;

/** The routes, answering what the test lines up per path. */
function routes() {
  const replies = new Map<string, Reply[]>();
  const sent: { path: string; body: unknown }[] = [];
  const next = (path: string): Reply => {
    const queue = replies.get(path) ?? [];
    const reply = queue.length > 1 ? queue.shift() : queue[0];
    if (reply === undefined) throw new Error(`no reply for ${path}`);
    return reply;
  };
  const transport: BuddyTransport = {
    get: async (path) => next(path),
    post: async (path, body) => {
      sent.push({ path, body });
      return next(path);
    },
  };
  return {
    transport,
    sent,
    reply(path: string, ...answers: Reply[]) {
      replies.set(path, [...answers]);
    },
  };
}

/** Timers the test runs by hand. */
function timers() {
  const due: { id: number; ms: number; run: () => void }[] = [];
  let id = 0;
  const hand: BuddyTimers = {
    after: (run, ms) => {
      id += 1;
      due.push({ id, ms, run });
      return id;
    },
    cancel: (timer) => {
      const index = due.findIndex((entry) => entry.id === timer);
      if (index >= 0) due.splice(index, 1);
    },
  };
  return {
    hand,
    delays: () => due.map((entry) => entry.ms),
    /** Runs the timers of exactly `ms`. */
    async run(ms: number) {
      for (const entry of due.filter((item) => item.ms === ms)) {
        hand.cancel(entry.id);
        entry.run();
      }
      await new Promise((resolve) => setTimeout(resolve, 1));
    },
  };
}

function client(fake = routes(), clock = timers()) {
  let changes = 0;
  const buddy = createBuddyClient({
    transport: fake.transport,
    changed: () => {
      changes += 1;
    },
    timers: clock.hand,
    visible: () => true,
  });
  return { buddy, fake, clock, changes: () => changes };
}

test("the page's paths are the server's", () => {
  expect(buddyRoutePaths).toEqual(serverPaths);
});

test("a reading: his state and persona; 404 buddy-absent is no Buddy; a first read that fails claims nothing", async () => {
  const { buddy, fake } = client();
  fake.reply(buddyRoutePaths.read, { ok: true, value: answer() });
  await buddy.read();
  expect(buddy.reading()).toEqual({
    state: "works",
    signIn: "not-needed",
    persona: persona(),
  });
  expect(buddy.absent()).toBe(false);
  fake.reply(buddyRoutePaths.read, {
    ok: false,
    value: { error: "buddy-absent" },
  });
  await buddy.read();
  expect(buddy.absent()).toBe(true);
  expect(buddy.reading()).toBeNull();
  const fresh = client();
  fresh.fake.reply(buddyRoutePaths.read, {
    ok: false,
    value: { error: "operation-failed" },
  });
  await fresh.buddy.read();
  expect(fresh.buddy.reading()).toEqual({
    state: "unknown",
    signIn: "unknown",
    persona: null,
  });
});

test("a change of the persona: the revision read and the confirmation sent; saved, refused members, changed meanwhile", async () => {
  const { buddy, fake, clock } = client();
  fake.reply(buddyRoutePaths.read, { ok: true, value: answer() });
  await buddy.read();
  const draft = {
    ...draftOf(buddy.reading()?.persona ?? null, "cs"),
    buddyName: "Rex",
  };
  const saved = persona({
    buddyName: "Rex",
    confirmed: true,
    revision: "d".repeat(64),
    pending: true,
  });
  fake.reply(buddyRoutePaths.persona, {
    ok: true,
    value: {
      kind: "persona",
      outcome: "written",
      persona: saved,
      applied: { state: "waiting" },
    },
  });
  expect(await buddy.savePersona(draft, true, "cs")).toEqual({
    kind: "saved",
    pending: true,
  });
  expect(fake.sent.at(-1)).toEqual({
    path: buddyRoutePaths.persona,
    body: {
      buddyName: "Rex",
      address: "vy",
      user: { nominative: "Bob", accusative: "Boba", dative: "Bobovi" },
      revision,
      confirm: true,
    },
  });
  expect(buddy.reading()?.persona).toEqual(saved);
  // Still on its way: the reading is asked again in ten seconds.
  expect(clock.delays()).toContain(buddyPendingReadMs);
  const refused = async (error: string) => {
    fake.reply(buddyRoutePaths.persona, { ok: false, value: { error } });
    return buddy.savePersona(draft, false, "cs");
  };
  expect(await refused("invalid-buddy-name")).toEqual({
    kind: "invalid",
    field: "buddy-name",
  });
  expect(await refused("invalid-user-dative")).toEqual({
    kind: "invalid",
    field: "user",
  });
  expect(await refused("invalid-revision")).toEqual({ kind: "failed" });
  const current = persona({ buddyName: "Max", revision: "e".repeat(64) });
  fake.reply(buddyRoutePaths.persona, {
    ok: false,
    value: { kind: "blocked", reason: "persona-changed", current },
  });
  expect(await buddy.savePersona(draft, false, "cs")).toEqual({
    kind: "changed",
  });
  // What is there now, to show and to change again over its revision.
  expect(buddy.reading()?.persona).toEqual(current);
  // English sends the one form in all three.
  fake.reply(buddyRoutePaths.persona, {
    ok: true,
    value: {
      kind: "persona",
      outcome: "written",
      persona: saved,
      applied: { state: "applied" },
    },
  });
  await buddy.savePersona(withYourName(draft, "Bob", "en"), false, "en");
  expect(fake.sent.at(-1)?.body).toMatchObject({
    user: { nominative: "Bob", accusative: "Bob", dative: "Bob" },
    revision: "e".repeat(64),
  });
});

// ---- An answer never takes back what the page knows (Pablo's review) -----

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
const revA = "a".repeat(64);
const revB = "b".repeat(64);
const revC = "f".repeat(64);
const readingOf = (
  revision: string,
  overrides: Record<string, unknown> = {},
) => ({
  ok: true,
  value: answer({ persona: persona({ revision }), ...overrides }),
});
const savedAs = (revision: string, buddyName = "Rex") => ({
  ok: true,
  value: {
    kind: "persona",
    outcome: "written",
    persona: persona({ buddyName, revision, confirmed: true }),
    applied: { state: "applied" },
  },
});

/** Routes whose GETs answer only when the test releases them, in order;
 * POSTs answer what the test lined up, or wait for it (`hold`). */
function heldRoutes() {
  const gets: ((reply: Reply) => void)[] = [];
  const posts = new Map<string, Reply[]>();
  const held: ((reply: Reply) => void)[] = [];
  const sent: { path: string; body: unknown }[] = [];
  let holding = false;
  const transport: BuddyTransport = {
    get: () =>
      new Promise((resolve) => {
        gets.push(resolve);
      }),
    post: (path, body) => {
      sent.push({ path, body });
      if (holding)
        return new Promise((resolve) => {
          held.push(resolve);
        });
      const reply = posts.get(path)?.shift();
      if (reply === undefined) throw new Error(`no reply for ${path}`);
      return Promise.resolve(reply);
    },
  };
  return {
    transport,
    sent,
    asked: () => gets.length,
    reply(path: string, ...replies: Reply[]) {
      posts.set(path, [...replies]);
    },
    hold(on: boolean) {
      holding = on;
    },
    /** The GET asked `index`-th answers now. */
    async release(index: number, reply: Reply) {
      const resolve = gets[index];
      if (resolve === undefined) throw new Error(`no GET ${index}`);
      resolve(reply);
      await tick();
    },
    async answerHeld(index: number, reply: Reply) {
      held[index]?.(reply);
      await tick();
    },
  };
}

function heldClient() {
  const routes = heldRoutes();
  const clock = timers();
  const buddy = createBuddyClient({
    transport: routes.transport,
    changed: () => undefined,
    timers: clock.hand,
    visible: () => true,
  });
  return { buddy, routes };
}

test("a reading begun before a save answered is dropped and asked again: the saved persona stays, and the next save names its revision", async () => {
  const { buddy, routes } = heldClient();
  const first = buddy.read();
  await routes.release(0, readingOf(revA));
  await first;
  // A reading under way (the pending re-read, a move to the page)...
  const overtaken = buddy.read();
  // ...while the person saves; the server answers revision B.
  routes.reply(buddyRoutePaths.persona, savedAs(revB));
  const draft = {
    ...draftOf(buddy.reading()?.persona ?? null, "cs"),
    buddyName: "Rex",
  };
  expect(await buddy.savePersona(draft, true, "cs")).toEqual({
    kind: "saved",
    pending: false,
  });
  expect(buddy.reading()?.persona?.revision).toBe(revB);
  // The earlier reading answers with A, served before the write.
  await routes.release(1, readingOf(revA));
  expect(buddy.reading()?.persona?.revision).toBe(revB);
  expect(buddy.reading()?.persona?.buddyName).toBe("Rex");
  // It was asked again, and that answer is the server's of now.
  expect(routes.asked()).toBe(3);
  await routes.release(
    2,
    readingOf(revB, {
      persona: persona({ revision: revB, buddyName: "Rex", confirmed: true }),
    }),
  );
  await overtaken;
  expect(buddy.reading()?.persona).toMatchObject({
    revision: revB,
    buddyName: "Rex",
    confirmed: true,
  });
  // The next save names B, not A: no avoidable 409.
  routes.reply(buddyRoutePaths.persona, savedAs(revC, "Max"));
  await buddy.savePersona({ ...draft, buddyName: "Max" }, false, "cs");
  expect(routes.sent.at(-1)?.body).toMatchObject({ revision: revB });
});

test("a reading begun before a 409 installed the persona there now is dropped too", async () => {
  const { buddy, routes } = heldClient();
  const first = buddy.read();
  await routes.release(0, readingOf(revA));
  await first;
  const overtaken = buddy.read();
  routes.reply(buddyRoutePaths.persona, {
    ok: false,
    value: {
      kind: "blocked",
      reason: "persona-changed",
      current: persona({ buddyName: "Max", revision: revC }),
    },
  });
  const draft = draftOf(buddy.reading()?.persona ?? null, "cs");
  expect(await buddy.savePersona(draft, false, "cs")).toEqual({
    kind: "changed",
  });
  expect(buddy.reading()?.persona?.revision).toBe(revC);
  await routes.release(1, readingOf(revA));
  expect(buddy.reading()?.persona).toMatchObject({
    revision: revC,
    buddyName: "Max",
  });
  await routes.release(
    2,
    readingOf(revC, { persona: persona({ buddyName: "Max", revision: revC }) }),
  );
  await overtaken;
  expect(buddy.reading()?.persona?.revision).toBe(revC);
  routes.reply(buddyRoutePaths.persona, savedAs(revB));
  await buddy.savePersona(draft, false, "cs");
  expect(routes.sent.at(-1)?.body).toMatchObject({ revision: revC });
});

test("an older save's answer that arrives after a newer one's is not installed", async () => {
  const { buddy, routes } = heldClient();
  const first = buddy.read();
  await routes.release(0, readingOf(revA));
  await first;
  routes.hold(true);
  const draft = draftOf(buddy.reading()?.persona ?? null, "cs");
  const older = buddy.savePersona({ ...draft, buddyName: "Rex" }, false, "cs");
  const newer = buddy.savePersona({ ...draft, buddyName: "Max" }, false, "cs");
  await tick();
  await routes.answerHeld(1, savedAs(revC, "Max"));
  await routes.answerHeld(0, savedAs(revB, "Rex"));
  await Promise.all([older, newer]);
  expect(buddy.reading()?.persona).toMatchObject({
    revision: revC,
    buddyName: "Max",
  });
});

test("a reading overtaken every time stops after its tries and keeps what the page knows", async () => {
  const { buddy, routes } = heldClient();
  const first = buddy.read();
  await routes.release(0, readingOf(revA));
  await first;
  const overtaken = buddy.read();
  const names = ["Rex", "Max", "Ben"];
  const revisions = ["1", "2", "3"].map((digit) => digit.repeat(64));
  for (let attempt = 0; attempt < buddyReadAttempts; attempt += 1) {
    routes.reply(
      buddyRoutePaths.persona,
      savedAs(revisions[attempt] ?? revA, names[attempt]),
    );
    await buddy.savePersona(
      {
        ...draftOf(buddy.reading()?.persona ?? null, "cs"),
        buddyName: names[attempt] ?? "",
      },
      false,
      "cs",
    );
    await routes.release(attempt + 1, readingOf(revA));
  }
  await overtaken;
  expect(routes.asked()).toBe(1 + buddyReadAttempts);
  expect(buddy.reading()?.persona).toMatchObject({
    revision: revisions[2],
    buddyName: "Ben",
  });
});
