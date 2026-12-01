import { expect, test } from "bun:test";
import { namesConfirmed, namesStep } from "../src/buddy/names-confirmed";
import type { BuddyPersonaShown } from "../src/buddy/persona-save";
import { type BuddyReading, buddyFact } from "../src/launchpad/buddy-view";
import type { ContentItem, ContentList } from "../src/launchpad/content-client";
import type { ContentFact } from "../src/launchpad/content-view";
import {
  aiHeldByBuddy,
  appsSetupLine,
  type BuddyFact,
  basicState,
  basicsDone,
  basicsOf,
  buddyGate,
  buddyLaterIn,
  buddyLaterKey,
  buddyNextOf,
  contentBlockedBy,
  firstProgress,
  freshTourProgress,
  isStartRequest,
  keepBuddyLater,
  nextBasic,
  putsOffBuddy,
  readFragment,
  shellSetup,
  startDecision,
  type TourFacts,
  type TourStep,
  tourStep,
  tourStop,
  withBuddySetup,
} from "../src/launchpad/first-run";
import { pageGuide } from "../src/launchpad/guides";
import { messages } from "../src/launchpad/messages";
import {
  type StartFacts,
  startCount,
  startView,
} from "../src/launchpad/start-view";
import { parseShellSetup } from "../src/shell/contract";
import { shellMessages } from "../src/shell/messages";
import { columnSetupPrompt } from "../src/shell/view";

// Decision F65 in the first run: on an Osobní Prostředí with Buddy his step
// "Seznamte se s Buddym" is the first of four basics (root decision 0210's
// night addendum point 10), done only when he is signed in and the person
// confirmed his names; elsewhere the basics stay three. The order leads the
// tour, the line in Apps and the shell's prompt to Buddy first, but the
// agents' AI is not locked behind him (the shaping's Q4, `buddyGate`).

const cs = messages("cs");
const en = messages("en");
const personalspace: ContentItem = {
  kind: "personalspace",
  login: "octocat",
  state: "absent",
};
const missing: ContentFact = { state: "missing", item: personalspace };
const list: ContentList = { allowed: true, items: [personalspace] };

const fact = (
  signIn: "connected" | "none" | "unknown" | "not-needed",
  confirmed: boolean,
): BuddyFact => ({ signIn, confirmed });

const tour = (overrides: Partial<TourFacts> = {}): TourFacts => ({
  preset: "hosted-personal",
  ai: "missing",
  github: "missing",
  content: missing,
  ...overrides,
});

const persona = (confirmed: boolean): BuddyPersonaShown => ({
  buddyName: "Rex",
  address: "vy",
  user: { nominative: "Bob", accusative: "Boba", dative: "Bobovi" },
  confirmed,
  revision: "b".repeat(64),
  pending: false,
});

test("four basics with Buddy, three elsewhere; the count follows", () => {
  expect(basicsOf(tour())).toEqual(["ai", "github", "content"]);
  expect(basicsOf(tour({ buddy: "loading" }))).toEqual([
    "buddy",
    "ai",
    "github",
    "content",
  ]);
  expect(startCount(tour())).toBe("0/3");
  expect(startCount(tour({ buddy: fact("none", false) }))).toBe("0/4");
  expect(
    startCount(tour({ buddy: fact("connected", true), ai: "connected" })),
  ).toBe("2/4");
  expect(
    basicsDone(
      tour({
        buddy: fact("connected", true),
        ai: "connected",
        github: "connected",
        content: { state: "ready" },
      }),
    ),
  ).toBe(4);
  // Without Buddy here his basic is nothing to do.
  expect(basicState(tour(), "buddy")).toBe("done");
});

test("Buddy's basic is done only when he is signed in and his names are confirmed", () => {
  const state = (buddy: BuddyFact) => basicState(tour({ buddy }), "buddy");
  expect(state(fact("connected", true))).toBe("done");
  expect(state(fact("connected", false))).toBe("missing");
  expect(state(fact("none", true))).toBe("missing");
  expect(state(fact("none", false))).toBe("missing");
  // Not confirmed is known, whatever his sign-in reads.
  expect(state(fact("unknown", false))).toBe("missing");
  // Confirmed while his sign-in cannot be read: not known, no claim; and a
  // reading that failed knows nothing of his names either.
  expect(state(fact("unknown", true))).toBe("unknown");
  expect(state({ signIn: "unknown", confirmed: null })).toBe("unknown");
  expect(
    nextBasic(tour({ buddy: { signIn: "unknown", confirmed: null } })),
  ).toBe("ai");
  expect(state("loading")).toBe("unknown");
  // Buddy GEN4 (plan LZD-0033) has no sign-in of his own: his names alone.
  expect(state(fact("not-needed", true))).toBe("done");
  expect(state(fact("not-needed", false))).toBe("missing");
  expect(buddyNextOf(fact("not-needed", false))).toBe("introduce");
  expect(buddyNextOf(fact("not-needed", true))).toBeUndefined();
});

test("the order: Buddy first, then the AI, GitHub and the content; not known yet waits; a Buddy that cannot be read holds nothing", () => {
  expect(nextBasic(tour({ buddy: fact("none", false) }))).toBe("buddy");
  expect(nextBasic(tour({ buddy: "loading" }))).toBeUndefined();
  expect(nextBasic(tour({ buddy: fact("connected", true) }))).toBe("ai");
  expect(nextBasic(tour({ buddy: fact("unknown", true) }))).toBe("ai");
  expect(
    nextBasic(
      tour({
        buddy: fact("connected", false),
        ai: "connected",
        github: "connected",
        content: { state: "ready" },
      }),
    ),
  ).toBe("buddy");
  expect(nextBasic(tour())).toBe("ai");
  // A work Environment has no Buddy and keeps its three.
  expect(nextBasic(tour({ preset: "hosted-organization-personal" }))).toBe(
    "ai",
  );
  expect(firstProgress(tour({ buddy: "loading" }))).toBeNull();
  expect(firstProgress(tour({ buddy: fact("none", false) }))).toEqual(
    freshTourProgress,
  );
});

test("the agents' AI is not locked behind Buddy: offered beside his step, the content's turn as before; the gate is one place", () => {
  expect(buddyGate).toEqual({ ai: "offered" });
  const facts = tour({ buddy: fact("none", false) });
  expect(aiHeldByBuddy(facts)).toBe(false);
  expect(aiHeldByBuddy(facts, { ai: "after-buddy" })).toBe(true);
  expect(
    aiHeldByBuddy(tour({ buddy: fact("connected", true) }), {
      ai: "after-buddy",
    }),
  ).toBe(false);
  expect(aiHeldByBuddy(tour(), { ai: "after-buddy" })).toBe(false);
  // The content waits for the AI and GitHub, never for Buddy.
  expect(
    contentBlockedBy({ ...facts, ai: "connected", github: "connected" }),
  ).toBeNull();
  const start: StartFacts = {
    ...facts,
    aiReading: { state: "missing", providers: [] },
    githubLogin: null,
    list,
    buddyStep: {
      reading: {
        state: "waits",
        signIn: "none",
        persona: persona(false),
      } satisfies BuddyReading,
      signIn: { kind: "idle" },
      now: 0,
    },
  };
  const view = startView(start, cs);
  expect(view?.steps.map((step) => [step.basic, step.mark])).toEqual([
    ["buddy", "now"],
    ["ai", "now"],
    ["github", "later"],
    ["content", "later"],
  ]);
  // The AI step offers its two sign-ins while Buddy's step is missing.
  expect(view?.ai.kind).toBe("choose");
  expect(view?.intro).toBe("Hotovo 0 ze 4 kroků.");
  expect(view?.total).toBe(4);
  expect(view?.steps[0]?.title).toBe("Seznamte se s Buddym");
  expect(view?.buddy?.action).toBe("sign-in");
  // Without Buddy: three steps, no Buddy view.
  const { buddy: _buddy, buddyStep: _step, ...elsewhere } = start;
  const without = startView(elsewhere, cs);
  expect(without?.steps.map((step) => step.basic)).toEqual([
    "ai",
    "github",
    "content",
  ]);
  expect(without?.buddy).toBeNull();
  expect(without?.intro).toBe("Hotovo 0 ze 3 kroků.");
});

test("the tour and the line in Apps lead to Buddy first; each stop at most a dozen words", () => {
  const facts = tour({ buddy: fact("none", false) });
  expect(tourStep(facts, freshTourProgress, null)).toBe("gear");
  expect(tourStep(facts, freshTourProgress, "start")).toBe("buddy");
  const apps = { chat: true, automate: true };
  expect(tourStop("gear", facts, apps, cs)).toEqual({
    target: "gear",
    title: "Nejdřív se seznamte s Buddym",
    text: null,
    next: null,
    later: true,
  });
  const stop = tourStop("buddy", facts, apps, cs);
  expect(stop).toEqual({
    target: "start-buddy",
    title: "Seznamte se s Buddym",
    text: "Přihlaste ho a řekněte, jak vám má říkat.",
    next: null,
    later: true,
  });
  for (const copy of [cs, en]) {
    const words = tourStop("buddy", facts, apps, copy);
    expect(
      `${words.title} ${words.text ?? ""}`.trim().split(/\s+/).length,
    ).toBeLessThanOrEqual(12);
  }
  expect(appsSetupLine(facts, cs)).toEqual({
    tone: "info",
    icon: "sparks",
    text: "Buddy na vás čeká.",
    actions: [{ action: "open-start", label: "Seznámit se" }],
  });
});

test("the tour's stop at Buddy GEN4's step asks only for his names, no sign-in", () => {
  const apps = { chat: true, automate: true };
  const gen4 = tour({ buddy: fact("not-needed", false) });
  expect(tourStop("buddy", gen4, apps, cs)).toEqual({
    target: "start-buddy",
    title: "Seznamte se s Buddym",
    text: "Řekněte mu, jak vám má říkat.",
    next: null,
    later: true,
  });
  expect(tourStop("buddy", gen4, apps, en).text).toBe(
    "Tell him what to call you.",
  );
  // Buddy GEN3 is still asked to be signed in.
  expect(
    tourStop("buddy", tour({ buddy: fact("none", false) }), apps, cs).text,
  ).toBe("Přihlaste ho a řekněte, jak vám má říkat.");
});

test("the shell's prompt counts four with Buddy: his step in its document, additive in v1", () => {
  const read = {
    preset: "hosted-personal",
    ai: "connected" as const,
    github: "connected" as const,
    list,
    job: null,
  };
  expect(shellSetup({ ...read, buddy: fact("none", false) })).toMatchObject({
    buddy: "missing",
  });
  expect(shellSetup({ ...read, buddy: fact("connected", true) })).toMatchObject(
    { buddy: "ready" },
  );
  expect(shellSetup({ ...read, buddy: fact("unknown", true) })).toMatchObject({
    buddy: "unknown",
  });
  expect(shellSetup(read)).not.toHaveProperty("buddy");
  expect(parseShellSetup({ github: "connected", buddy: "missing" })).toEqual({
    buddy: "missing",
    github: "connected",
  });
  expect(parseShellSetup({ github: "connected", buddy: "later" })).toBe(false);
  const environment = "personal-example";
  const shell = (setup: Record<string, unknown>) =>
    ({
      current: environment,
      environments: [
        {
          id: environment,
          kind: "personal",
          apps: { apps: "/", chat: null, automate: null },
        },
      ],
      setup,
    }) as unknown as Parameters<typeof columnSetupPrompt>[0];
  const prompt = columnSetupPrompt(
    shell({ buddy: "missing", ai: "ready", github: "connected" }),
    shellMessages("cs"),
    "apps",
  );
  expect(prompt).toMatchObject({ done: 2, total: 4 });
  expect(prompt?.text).toBe("Dokončit nastavení (2 ze 4)");
  expect(
    columnSetupPrompt(
      shell({ ai: "missing", github: "connected" }),
      shellMessages("cs"),
      "apps",
    ),
  ).toMatchObject({ done: 1, total: 3 });
});

test("the guide of Začínáme with Buddy has four stops, his step among them; Nastavení → Buddy has its own", () => {
  const facts = {
    kind: "personal" as const,
    locale: "cs" as const,
    composio: null,
    vault: { vault: null, person: null },
    start: "basics" as const,
    tools: null,
  };
  const start = pageGuide(
    { view: "settings", section: "start" },
    { ...facts, buddy: true },
    cs,
  );
  expect(start.help).toBe("settings-start-buddy");
  expect(start.guides[0]?.steps.map((step) => step.at)).toEqual([
    "start-steps",
    "start-buddy",
    "start-ai",
    "start-github",
  ]);
  expect(
    pageGuide({ view: "settings", section: "start" }, facts, cs).help,
  ).toBe("settings-start");
  const buddy = pageGuide(
    { view: "settings", section: "buddy" },
    { ...facts, buddy: true },
    cs,
  );
  expect(buddy.help).toBe("settings-buddy");
  expect(buddy.guides[0]?.steps.map((step) => step.at)).toEqual([
    "buddy-state",
    "buddy-persona",
    "buddy-channels",
  ]);
  expect(
    pageGuide({ view: "settings", section: "buddy" }, facts, cs).help,
  ).toBeNull();
});

// ---- Buddy's bubble before the meeting (decision F60's addendum of
// 2026-10-26): what his step needs next in the shell document, and the
// request of his bubble that opens his dialog in Začínáme. ----

test("what Buddy's step needs next, for his bubble: his sign-in, then his introduction, and nothing once his names are confirmed or not known", () => {
  expect(buddyNextOf(fact("none", false))).toBe("sign-in");
  expect(buddyNextOf(fact("unknown", false))).toBe("sign-in");
  expect(buddyNextOf(fact("connected", false))).toBe("introduce");
  // After the meeting a sign-out is his own window's to say.
  expect(buddyNextOf(fact("none", true))).toBeUndefined();
  expect(buddyNextOf(fact("connected", true))).toBeUndefined();
  expect(buddyNextOf({ signIn: "none", confirmed: null })).toBeUndefined();
  expect(buddyNextOf("loading")).toBeUndefined();
  const setupOf = (buddy: BuddyFact) =>
    shellSetup({
      preset: "hosted-personal",
      ai: "missing",
      github: "missing",
      list,
      job: null,
      buddy,
    });
  expect(setupOf(fact("none", false))).toMatchObject({
    buddy: "missing",
    buddyNext: "sign-in",
  });
  expect(setupOf(fact("connected", false))).toMatchObject({
    buddy: "missing",
    buddyNext: "introduce",
  });
  // Signed out after the meeting: missing, and nothing next for the bubble.
  const after = setupOf(fact("none", true));
  expect(after?.buddy).toBe("missing");
  expect(Object.hasOwn(after ?? {}, "buddyNext")).toBe(false);
  expect(
    Object.hasOwn(setupOf(fact("connected", true)) ?? {}, "buddyNext"),
  ).toBe(false);
  // What the document carries, its parser takes.
  expect(parseShellSetup(setupOf(fact("connected", false)))).toEqual(
    setupOf(fact("connected", false)),
  );
  // While GitHub is not known here, the server's setup stays, with Buddy's
  // members from this page's own reading.
  const server = setupOf(fact("none", false));
  if (server === undefined) throw new Error("a setup");
  expect(withBuddySetup(server, fact("connected", false))).toEqual({
    ...server,
    buddy: "missing",
    buddyNext: "introduce",
  });
  const met = withBuddySetup(server, fact("connected", true));
  const { buddyNext: _next, ...rest } = server;
  expect(met).toEqual({ ...rest, buddy: "ready" });
  expect(Object.hasOwn(met, "buddyNext")).toBe(false);
});

test("his bubble's request opens his dialog where his step stands, only where he is and until his names are confirmed; any other value is ignored", () => {
  // The fragment: exactly the requests the Launchpad knows.
  expect(readFragment("#lazurio-start=meet-buddy")).toEqual({
    token: "",
    start: "meet-buddy",
  });
  expect(readFragment("#t0ken&lazurio-start=meet-buddy")).toEqual({
    token: "t0ken",
    start: "meet-buddy",
  });
  for (const ignored of [
    "#lazurio-start=meet-buddy-now",
    "#lazurio-start=MEET-BUDDY",
    "#lazurio-start=meet%20buddy",
    "#lazurio-start=",
    "#lazurio-start=open-start",
    "#lazurio-start=%3Cscript%3E",
  ])
    expect({ ignored, start: readFragment(ignored).start }).toEqual({
      ignored,
      start: null,
    });
  expect(isStartRequest("meet-buddy")).toBe(true);
  expect(isStartRequest("sign-in-gh")).toBe(true);
  expect(isStartRequest("toString")).toBe(false);
  expect(isStartRequest(undefined)).toBe(false);
  // Where Buddy is, until his names are confirmed: his dialog.
  const asked = (overrides: Partial<TourFacts>) =>
    startDecision("meet-buddy", tour(overrides));
  expect(asked({ buddy: fact("none", false) })).toBe("meet-buddy");
  expect(asked({ buddy: fact("connected", false) })).toBe("meet-buddy");
  // A reading that failed: the dialog says what it knows.
  expect(asked({ buddy: { signIn: "unknown", confirmed: null } })).toBe(
    "meet-buddy",
  );
  // Not read yet: it waits.
  expect(asked({ buddy: "loading" })).toBe("wait");
  // Met already, or no Buddy here, or no person's first run: nothing.
  expect(asked({ buddy: fact("none", true) })).toBe("drop");
  expect(asked({ buddy: fact("connected", true) })).toBe("drop");
  expect(asked({})).toBe("drop");
  expect(
    asked({ buddy: fact("none", false), preset: "hosted-organization-team" }),
  ).toBe("drop");
  expect(asked({ buddy: fact("none", false), audience: "public" })).toBe(
    "drop",
  );
  // Nothing of GitHub, the AI or the content decides it.
  expect(
    asked({ buddy: fact("none", false), ai: "loading", github: "unknown" }),
  ).toBe("meet-buddy");
});

test("names confirmed but still owed to ~/Buddy: the tour neither leads to Buddy's step nor sends Nastavení → Buddy back to Začínáme (Matěj 2026-11-28)", () => {
  // Buddy GEN4's names saved while he works: the page says „Projeví se, až
  // Buddy dokončí, co právě dělá“ and the step's row shows them as told.
  const reading: BuddyReading = {
    state: "works",
    signIn: "not-needed",
    persona: { ...persona(true), pending: true },
  };
  const buddy = buddyFact(reading);
  expect(buddy).toEqual({ signIn: "not-needed", confirmed: null });
  const ready = tour({
    buddy,
    ai: "connected",
    github: "connected",
    content: { state: "ready" },
  });
  // Nothing is left for the person: no step leads back to Buddy's.
  expect(nextBasic(ready)).toBeNull();
  expect(basicState(ready, "buddy")).toBe("unknown");
  expect(tourStep(ready, freshTourProgress, "start")).not.toBe("buddy");
  // „Upravit“ opens Nastavení → Buddy: no stop sends the person back.
  expect(tourStep(ready, freshTourProgress, "buddy")).not.toBe(
    "settings-start",
  );
  expect(buddyNextOf(buddy)).toBeUndefined();
  // Another basic still missing is led to as before, not Buddy's.
  expect(tourStep(tour({ buddy }), freshTourProgress, "start")).toBe("ai");
  // Once ~/Buddy holds the names the step is done; unconfirmed it is missing.
  expect(
    buddyFact({ ...reading, persona: { ...persona(true), pending: false } }),
  ).toEqual({ signIn: "not-needed", confirmed: true });
  expect(buddyFact({ ...reading, persona: persona(false) })).toEqual({
    signIn: "not-needed",
    confirmed: false,
  });
  // His meeting and gate keep the strict rule: still closed while pending.
  expect(namesConfirmed({ ...persona(true), pending: true }, true)).toBe(false);
  expect(namesStep({ ...persona(true), pending: true }, true)).toBeNull();
  expect(namesStep({ ...persona(true), pending: true }, false)).toBe(true);
  expect(namesStep(persona(false), true)).toBe(false);
});

test("Dokončím později on Buddy's step puts it behind the other basics: the tour and the line in Apps lead to the rest, then to his step again; the count keeps him (Matěj 2026-11-29)", () => {
  const gen4 = fact("not-needed", false);
  const off = (overrides: Partial<TourFacts> = {}) =>
    tour({ buddy: gen4, buddyLater: true, ...overrides });
  // Not put off: his step leads, as F65 says.
  expect(nextBasic(tour({ buddy: gen4 }))).toBe("buddy");
  expect(nextBasic(tour({ buddy: gen4, buddyLater: false }))).toBe("buddy");
  // Put off: the AI, GitHub and the content first.
  expect(nextBasic(off())).toBe("ai");
  expect(nextBasic(off({ ai: "connected" }))).toBe("github");
  expect(nextBasic(off({ ai: "connected", github: "connected" }))).toBe(
    "content",
  );
  // Not known yet waits, as without Buddy.
  expect(nextBasic(off({ ai: "loading" }))).toBeUndefined();
  // The rest done: his step leads again.
  const rest = {
    ai: "connected",
    github: "connected",
    content: { state: "ready" },
  } as const;
  expect(nextBasic(off(rest))).toBe("buddy");
  // Met him: nothing is left, the mark changes nothing.
  expect(
    nextBasic(off({ ...rest, buddy: fact("not-needed", true) })),
  ).toBeNull();
  expect(
    nextBasic(tour({ buddy: "loading", buddyLater: true })),
  ).toBeUndefined();

  // The tour follows the order.
  expect(tourStep(off(), freshTourProgress, null)).toBe("gear");
  expect(tourStep(off(), freshTourProgress, "start")).toBe("ai");
  expect(tourStep(off(rest), freshTourProgress, "start")).toBe("buddy");
  const apps = { chat: true, automate: true };
  expect(tourStop("gear", off(), apps, cs).title).toBe("Nejdřív připojte AI");
  expect(appsSetupLine(off(), cs)?.text).toBe(cs.setupAi);
  expect(appsSetupLine(off(rest), cs)?.text).toBe("Buddy na vás čeká.");

  // His step stays in Začínáme and in the count until he is met.
  expect(basicsDone(off(rest))).toBe(3);
  expect(startCount(off(rest))).toBe("3/4");
});

test("only a stop that leads to Buddy's step puts it off, and only once; elsewhere Dokončím později puts the tour away for this view", () => {
  const gen4 = fact("not-needed", false);
  const leads = tour({ buddy: gen4 });
  for (const step of [
    "gear",
    "settings-start",
    "buddy",
  ] as const satisfies readonly TourStep[])
    expect(putsOffBuddy(leads, step)).toBe(true);
  expect(putsOffBuddy(leads, "apps")).toBe(false);
  // Already put off, and leading again after the rest: the view only.
  const again = tour({
    buddy: gen4,
    buddyLater: true,
    ai: "connected",
    github: "connected",
    content: { state: "ready" },
  });
  expect(nextBasic(again)).toBe("buddy");
  expect(putsOffBuddy(again, "buddy")).toBe(false);
  // Another basic leads, or no Buddy here: nothing to put off.
  expect(putsOffBuddy(tour({ buddy: fact("not-needed", true) }), "gear")).toBe(
    false,
  );
  expect(putsOffBuddy(tour(), "gear")).toBe(false);
  // Buddy GEN3, whose step has a sign-in too, the same.
  expect(putsOffBuddy(tour({ buddy: fact("none", false) }), "buddy")).toBe(
    true,
  );
});

test("the mark of a put-off step is kept per Environment in this browser; a storage that refuses keeps nothing and says not put off", () => {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  expect(buddyLaterKey("env-a")).toBe("lazurio.buddy-later:env-a");
  expect(buddyLaterIn(storage, "env-a")).toBe(false);
  keepBuddyLater(storage, "env-a");
  expect(buddyLaterIn(storage, "env-a")).toBe(true);
  expect(buddyLaterIn(storage, "env-b")).toBe(false);
  const refusing = {
    getItem: (): string | null => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  expect(() => keepBuddyLater(refusing, "env-a")).not.toThrow();
  expect(buddyLaterIn(refusing, "env-a")).toBe(false);
});
