import { expect, test } from "bun:test";
import type { PersonaSaveAnswer } from "../src/buddy/persona-save";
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

test("his routes say when his step changed: names written, not a save that changed nothing", async () => {
  let changes = 0;
  let saved: "written" | "unchanged" = "written";
  const routes = createBuddyRoutes({
    present: () => true,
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
    changed: () => {
      changes += 1;
    },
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
  const persona = { ...values, revision: null, confirm: true };
  await post(buddyRoutePaths.persona, persona);
  expect(changes).toBe(1);
  saved = "unchanged";
  await post(buddyRoutePaths.persona, persona);
  expect(changes).toBe(1);
});
