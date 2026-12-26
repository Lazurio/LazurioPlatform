import { expect, test } from "bun:test";
import type { BuddyFacts } from "../src/buddy/status";
import {
  type MachineBinding,
  parseMachineBinding,
} from "../src/folder/machine-binding";
import { launchpadBoot } from "../src/launchpad/boot-document";
import {
  buddyGateAnswer,
  buddyGatePath,
  buddyOpenOf,
  buddyT3Active,
} from "../src/launchpad/buddy-gate";
import { publicEntry } from "../src/launchpad/chat";
import {
  awaitsBuddyReading,
  parseEntryAnswer,
} from "../src/launchpad/chat-view";
import { createSetupCache } from "../src/launchpad/setup-state";
import type { ToolRunner } from "../src/tools/status";
import { bindings, withoutBuddyOrigin } from "./fixtures/machine-bindings";

// Buddy open (F60's addendum of 2026-11-09, Matěj's decision "Odkaz do
// Začínáme"): his bubble only once he runs and the person has his persona,
// and his own address leads to Začínáme until then.

const buddyOrigin = "https://buddy.example.lazurio.io";
const personalEntry = bindings.personalEntry as MachineBinding & {
  entry: NonNullable<MachineBinding["entry"]>;
};
const recorded = parseMachineBinding(
  JSON.parse(
    JSON.stringify({
      ...personalEntry,
      entry: {
        ...personalEntry.entry,
        buddyOrigin,
        buddyFolder: "/home/person/Buddy",
        buddyProfile: "buddy",
      },
    }),
  ),
) as MachineBinding & { entry: NonNullable<MachineBinding["entry"]> };
// An origin recorded without his folder names no Buddy (`buddyGeneration`).
const originOnly = { ...personalEntry.entry, buddyOrigin };
// Buddy with his folder and no origin of his window (F61 point 1).
const folderOnly = withoutBuddyOrigin(recorded);

const signedIn: BuddyFacts = { runtime: "shared-t3", active: true };

test("Buddy is open only as Buddy GEN4, with his names confirmed and his T3 Code running", () => {
  expect(buddyOpenOf(signedIn, true, true)).toBe(true);
  const closed: [BuddyFacts, boolean, boolean][] = [
    // No Buddy GEN4 named here.
    [{ runtime: "unknown" }, true, true],
    // No persona confirmed yet.
    [signedIn, false, true],
    // His T3 Code, the page his bubble frames, does not run.
    [signedIn, true, false],
  ];
  for (const [facts, confirmed, t3] of closed)
    expect({
      facts,
      confirmed,
      t3,
      open: buddyOpenOf(facts, confirmed, t3),
    }).toEqual({ facts, confirmed, t3, open: false });
});

test("Buddy GEN4 counts as running only when systemd says the shared T3 Code's unit is active; another entry asks nothing", async () => {
  const calls: (readonly string[])[] = [];
  const runner =
    (answer: "active" | "inactive" | "timeout" | "throws"): ToolRunner =>
    async (command) => {
      calls.push(command);
      if (answer === "throws") throw new Error("spawn");
      if (answer === "timeout") return "timeout";
      return {
        exitCode: answer === "active" ? 0 : 3,
        stdout: "",
        stderr: "",
      };
    };
  const service = (answer: Parameters<typeof runner>[0]) => ({
    run: runner(answer),
    env: { HOME: "/home/person" },
  });
  const gen4 = { ...personalEntry.entry, buddyFolder: "/home/person/Buddy" };
  expect(await buddyT3Active(service("active"), gen4)).toBe(true);
  expect(calls[0]).toEqual([
    "systemctl",
    "--user",
    "is-active",
    "--quiet",
    "t3code.service",
  ]);
  for (const answer of ["inactive", "timeout", "throws"] as const)
    expect(await buddyT3Active(service(answer), gen4)).toBe(false);
  const asked = calls.length;
  expect(await buddyT3Active(service("active"), originOnly)).toBe(false);
  expect(await buddyT3Active(service("active"))).toBe(false);
  expect(calls.length).toBe(asked);
});

test("the gate lets a navigation through while Buddy is open, and sends it to Začínáme otherwise", async () => {
  expect(buddyGatePath).toBe("/.lazurio/buddy/gate");
  const open = buddyGateAnswer(recorded.entry, true);
  expect(open.status).toBe(204);
  expect(open.headers.get("cache-control")).toBe("no-store");
  expect(await open.text()).toBe("");

  const closed = buddyGateAnswer(recorded.entry, false);
  expect(closed.status).toBe(303);
  expect(closed.headers.get("cache-control")).toBe("no-store");
  expect(recorded.entry.externalOrigin).toBe(
    "https://launchpad.example.lazurio.io",
  );
  // Začínáme of this Environment's own Launchpad, never composed from
  // Buddy's origin, with his dialog to open.
  expect(closed.headers.get("location")).toBe(
    `${recorded.entry.externalOrigin}/settings/start#lazurio-start=meet-buddy`,
  );

  // An entry that names no Buddy or no origin of his window, or none at all:
  // he is not here.
  for (const entry of [
    personalEntry.entry,
    originOnly,
    folderOnly.entry,
    null,
  ]) {
    const absent = buddyGateAnswer(entry, true);
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ error: "buddy-absent" });
  }
});

test("the page knows Buddy is here from the entry's public parts, which carry only his origin's shape", () => {
  const entry = publicEntry(recorded.entry);
  expect(entry?.buddyOrigin).toBe(buddyOrigin);
  expect(parseEntryAnswer({ kind: "entry", entry })).toEqual(entry);
  // Without Buddy the public parts are as before.
  for (const without of [personalEntry.entry, originOnly, folderOnly.entry])
    expect(Object.hasOwn(publicEntry(without) ?? {}, "buddyOrigin")).toBe(
      false,
    );
  // Another shape refuses the whole answer, as for every origin.
  for (const other of [
    "http://buddy.example.lazurio.io",
    "https://chat.example.lazurio.io",
    "https://buddy.example.lazurio.io/",
    42,
  ])
    expect(
      parseEntryAnswer({
        kind: "entry",
        entry: { ...entry, buddyOrigin: other },
      }),
    ).toBeNull();
});

test("the page's boot document names Buddy's bubble only while he is open", () => {
  const boot = (buddyOpen?: boolean, machine = recorded) =>
    launchpadBoot({
      preset: "hosted-personal",
      machine,
      locale: "cs",
      catalog: { kind: "catalog", organizations: [] },
      entry: machine.entry,
      tailnet: null,
      ...(buddyOpen === undefined ? {} : { buddyOpen }),
    });
  expect(boot(true).shell?.buddy).toEqual({ origin: buddyOrigin });
  for (const closed of [false, undefined])
    expect(Object.hasOwn(boot(closed).shell ?? {}, "buddy")).toBe(false);
  // The page learns he is here from the entry either way.
  expect(boot(false).entry?.buddyOrigin).toBe(buddyOrigin);
  // Without an origin there is no window to open, even where he works.
  const folder = boot(true, folderOnly);
  expect(Object.hasOwn(folder.shell ?? {}, "buddy")).toBe(false);
  expect(Object.hasOwn(folder.entry ?? {}, "buddyOrigin")).toBe(false);
});

test("the setup's cache keeps Buddy's open beside the setup, from one reading", async () => {
  let open = false;
  const cache = createSetupCache(async () => ({
    setup: undefined,
    buddyOpen: open,
  }));
  expect(cache.peek()).toBeUndefined();
  await cache.settled();
  expect(cache.peek()).toEqual({ setup: undefined, buddyOpen: false });
  open = true;
  cache.forget();
  await cache.settled();
  expect(cache.peek()?.buddyOpen).toBe(true);
});

test("a cold start: the first document leaves an open Buddy out, and the page reads again until the server's reading says", () => {
  const boot = (buddyOpen: boolean | undefined) =>
    launchpadBoot({
      preset: "hosted-personal",
      machine: recorded,
      locale: "cs",
      catalog: { kind: "catalog", organizations: [] },
      entry: recorded.entry,
      tailnet: null,
      ...(buddyOpen === undefined ? {} : { buddyOpen }),
    }).shell;
  const entry = publicEntry(recorded.entry);
  // Right after the Launchpad started its setup's cache is empty: the boot
  // document has neither his bubble nor `setup`, so the page reads again.
  const cold = boot(undefined);
  expect(cold?.buddy).toBeUndefined();
  expect(cold?.setup).toBeUndefined();
  expect(awaitsBuddyReading(entry, cold)).toBe(true);
  // The reading ended with Buddy open: the document names him, and the page
  // stops.
  const open = boot(true);
  expect(open?.buddy).toEqual({ origin: buddyOrigin });
  expect(awaitsBuddyReading(entry, open)).toBe(false);
  // The reading ended with Buddy not open: `setup` says it was read, and the
  // page stops too.
  const known =
    cold === null ? null : { ...cold, setup: { github: "connected" as const } };
  expect(awaitsBuddyReading(entry, known)).toBe(false);
  // Without Buddy, or without a document, there is nothing to wait for.
  expect(awaitsBuddyReading(publicEntry(personalEntry.entry), cold)).toBe(
    false,
  );
  expect(awaitsBuddyReading(entry, null)).toBe(false);
});
