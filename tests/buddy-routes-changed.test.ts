import { expect, test } from "bun:test";
import type { PersonaSaveAnswer } from "../src/buddy/persona-save";
import type { BuddySignIn } from "../src/buddy/sign-in";
import {
  buddyRoutePaths,
  createBuddyRoutes,
} from "../src/launchpad/buddy-routes";

// His routes tell the Launchpad when his step in Začínáme may have changed,
// so the page reads it again; moved here when his first meeting left.

const values = {
  buddyName: "Rex",
  address: "ty",
  user: { nominative: "Alena", accusative: "Alenu", dative: "Aleně" },
} as const;

test("his routes say when his step changed: a sign-in that finished, a sign-out, names written; nothing else", async () => {
  const changes: string[] = [];
  const answers: Record<string, Readonly<{ kind: string; reason?: string }>> = {
    start: { kind: "pending" },
    poll: { kind: "signed-in" },
    cancel: { kind: "cancelled" },
    signOut: { kind: "signed-out" },
  };
  let saved: "written" | "unchanged" = "written";
  const routes = createBuddyRoutes({
    present: () => true,
    signIn: {
      start: async () => answers.start,
      poll: async () => answers.poll,
      cancel: async () => answers.cancel,
      signOut: async () => answers.signOut,
    } as unknown as BuddySignIn,
    facts: async () => {
      throw new Error("not read here");
    },
    persona: {
      read: async () => null,
      save: async () =>
        ({
          kind: "persona",
          outcome: saved,
          persona: null,
          applied: { state: "applied" },
        }) as unknown as PersonaSaveAnswer,
    },
    locale: async () => "cs",
    headers: {},
    changed: () => changes.push("changed"),
  });
  const post = (path: string, body: unknown) =>
    routes.handle(
      new Request(`https://launchpad.ada.lazurio.io${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      new URL(`https://launchpad.ada.lazurio.io${path}`),
      () => undefined,
    );
  const session = { session: "0123456789abcdef0123456789abcdef" };
  await post(buddyRoutePaths.start, {});
  expect(changes).toEqual([]);
  await post(buddyRoutePaths.poll, session);
  expect(changes).toEqual(["changed"]);
  answers.poll = { kind: "pending" };
  await post(buddyRoutePaths.poll, session);
  await post(buddyRoutePaths.cancel, session);
  expect(changes).toEqual(["changed"]);
  await post(buddyRoutePaths.signOut, {});
  expect(changes).toEqual(["changed", "changed"]);
  const persona = { ...values, revision: null, confirm: true };
  await post(buddyRoutePaths.persona, persona);
  expect(changes.length).toBe(3);
  saved = "unchanged";
  await post(buddyRoutePaths.persona, persona);
  expect(changes.length).toBe(3);
});
