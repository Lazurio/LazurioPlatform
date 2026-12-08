import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { BuddyPersonaShown } from "../src/buddy/persona-save";
import { czechNames, namesFromInput } from "../src/launchpad/buddy-names";
import {
  type BuddyReading,
  type BuddyStepFacts,
  beatsOf,
  beatView,
  buddyFact,
  buddyNoticesView,
  buddyStateView,
  buddyStep,
  draftChanged,
  draftOf,
  draftReady,
  helloLine,
  introduceNav,
  introduceScreen,
  keepTogether,
  meetBeats,
  meetQuestionsAt,
  parseBuddyReading,
  personaBody,
  readGuideNoticesState,
  saveLine,
  unknownBuddyReading,
  withForm,
  withYourName,
} from "../src/launchpad/buddy-view";
import { messages } from "../src/launchpad/messages";
import { shellMessages } from "../src/shell/messages";

// Decision F65 in the page (buddy-view.ts): Začínáme's step "Seznamte se s
// Buddym", its dialog and Nastavení → Buddy, from `GET /api/buddy`; the
// prototype's guess of
// the person's name forms (prototypes-lazurio #90, `czechNames`).

const cs = messages("cs");
const en = messages("en");
const revision = "a".repeat(64);

const persona = (
  overrides: Partial<BuddyPersonaShown> = {},
): BuddyPersonaShown => ({
  buddyName: "Rex",
  address: "ty",
  user: { nominative: "Bob", accusative: "Boba", dative: "Bobovi" },
  confirmed: false,
  revision,
  pending: false,
  ...overrides,
});

const reading = (overrides: Partial<BuddyReading> = {}): BuddyReading => ({
  state: "works",
  signIn: "not-needed",
  persona: persona(),
  ...overrides,
});

const works = (confirmed: boolean) =>
  reading({
    state: "works",
    signIn: "not-needed",
    persona: persona({ confirmed }),
  });

const facts = (read: BuddyReading | null): BuddyStepFacts => ({
  reading: read,
});

test("the person's name in the forms Buddy writes it, guessed from how they say it (the prototype's cases)", () => {
  const cases: [string, string, string][] = [
    ["Matěj", "Matěje", "Matějovi"],
    ["Petr", "Petra", "Petrovi"],
    ["Pavel", "Pavla", "Pavlovi"],
    ["Marek", "Marka", "Markovi"],
    ["Zdeněk", "Zdeňka", "Zdeňkovi"],
    ["Daniel", "Daniela", "Danielovi"],
    ["Tomáš", "Tomáše", "Tomášovi"],
    ["Jiří", "Jiřího", "Jiřímu"],
    ["Honza", "Honzu", "Honzovi"],
    ["Pablo", "Pabla", "Pablovi"],
    ["Bob", "Boba", "Bobovi"],
    ["Johann", "Johanna", "Johannovi"],
    ["Anna", "Annu", "Anně"],
    ["Vanda", "Vandu", "Vandě"],
    ["Petra", "Petru", "Petře"],
    ["Jitka", "Jitku", "Jitce"],
    ["Tereza", "Terezu", "Tereze"],
    ["Lucie", "Lucii", "Lucii"],
    ["Matěj Suchánek", "Matěje Suchánka", "Matějovi Suchánkovi"],
    ["Anna Nováková", "Annu Novákovou", "Anně Novákové"],
  ];
  for (const [nominative, accusative, dative] of cases)
    expect(czechNames(nominative)).toEqual({ nominative, accusative, dative });
  // Spaces around the name do not reach the forms.
  expect(czechNames("  Matěj ")).toEqual({
    nominative: "Matěj",
    accusative: "Matěje",
    dative: "Matějovi",
  });
  // The field keeps what was typed; English has one form for all three.
  expect(namesFromInput("Matěj ", "cs")).toEqual({
    nominative: "Matěj ",
    accusative: "Matěje",
    dative: "Matějovi",
  });
  expect(namesFromInput(" Bob ", "en")).toEqual({
    nominative: " Bob ",
    accusative: "Bob",
    dative: "Bob",
  });
});

test("GET /api/buddy's answer as the page reads it: his state, his sign-in and his persona, or nothing of another shape", () => {
  const answer = {
    kind: "buddy",
    state: "works",
    signIn: { state: "not-needed" },
    locale: "cs",
    persona: persona({ confirmed: true }),
  };
  expect(parseBuddyReading(answer)).toEqual({
    state: "works",
    signIn: "not-needed",
    persona: persona({ confirmed: true }),
  });
  expect(
    parseBuddyReading({
      ...answer,
      state: "unknown",
      reason: "not-running",
      signIn: { state: "unknown" },
      persona: null,
    }),
  ).toEqual({
    state: "unknown",
    reason: "not-running",
    signIn: "unknown",
    persona: null,
  });
  for (const broken of [
    { ...answer, kind: "status" },
    { ...answer, state: "attention" },
    { ...answer, signIn: "not-needed" },
    // Buddy GEN3's sign-in states and his waiting state are gone with him.
    { ...answer, signIn: { state: "connected" } },
    { ...answer, signIn: { state: "none" } },
    { ...answer, state: "waits" },
    { ...answer, persona: { ...persona(), revision: "short" } },
    { ...answer, persona: { ...persona(), address: "oni" } },
    null,
  ])
    expect(parseBuddyReading(broken)).toBeNull();
});

test("Začínáme's step for Buddy GEN4: only his names, no sign-in", () => {
  const gen4 = (confirmed: boolean) =>
    reading({
      state: "works",
      signIn: "not-needed",
      persona: persona({ confirmed }),
    });
  // Names not confirmed yet: his introduction is the one thing to do.
  expect(buddyStep(facts(gen4(false)), cs)).toEqual({
    done: false,
    failed: false,
    parts: [
      {
        id: "persona",
        mark: "open",
        title: "Jméno a oslovení",
        status: "Zatím ne",
      },
    ],
    action: "introduce",
  });
  // Confirmed: done, with no "Přihlášení k ChatGPT – Připojeno" row.
  const done = buddyStep(facts(gen4(true)), cs);
  expect(done).toMatchObject({ done: true, failed: false, action: "edit" });
  expect(done.parts.map((part) => part.id)).toEqual(["persona"]);
  // While not read, and where the reading names no Buddy GEN4, nothing to do.
  expect(buddyStep(facts(null), cs).action).toBe("none");
  expect(
    buddyStep(facts(reading({ state: "unknown", signIn: "unknown" })), cs)
      .action,
  ).toBe("none");
});

test("his questions in his own words, his name, the person's name, then ty or vy: nothing chosen until the person chooses, and every line follows at once (F60's addendum of 2026-10-26)", () => {
  // The installer's proposal chooses nothing: an unconfirmed persona's
  // address is no choice, in Czech.
  const proposed = draftOf(persona({ address: "vy" }), "cs");
  expect(proposed.address).toBeNull();
  const asked = introduceScreen(proposed, "cs", cs);
  expect(asked).toEqual({
    askName: "Jak mi budete říkat?",
    askYou: "A jak mám říkat vám?",
    forms: "Takhle o vás budu psát:",
    askAddress: "Mám vám vykat, nebo tykat?",
    answers: { vy: "Vykej mi", ty: "Tykej mi" },
    chosen: null,
    traces: ["Buddy za Boba", "Výsledek pošli Bobovi"],
    fixable: true,
    ready: false,
  });
  // "Tykej mi": every line of his changes with it, and Pokračovat may go.
  const ty = introduceScreen({ ...proposed, address: "ty" }, "cs", cs);
  expect([ty.askName, ty.askYou, ty.forms, ty.askAddress, ty.chosen]).toEqual([
    "Jak mi budeš říkat?",
    "A jak mám říkat tobě?",
    "Takhle o tobě budu psát:",
    "Mám ti tykat, nebo vykat?",
    "ty",
  ]);
  expect(ty.ready).toBe(true);
  // "Vykej mi" chosen on purpose: the same words as before the choice, and
  // now it may go.
  const vy = introduceScreen({ ...proposed, address: "vy" }, "cs", cs);
  expect([vy.askName, vy.askAddress, vy.chosen, vy.ready]).toEqual([
    "Jak mi budete říkat?",
    "Mám vám vykat, nebo tykat?",
    "vy",
    true,
  ]);
  // A confirmed persona's address is the person's own choice: shown chosen.
  expect(
    draftOf(persona({ address: "ty", confirmed: true }), "cs").address,
  ).toBe("ty");
  // A blank name cannot be sent, whatever is chosen.
  expect(
    introduceScreen({ ...proposed, address: "ty", buddyName: "  " }, "cs", cs)
      .ready,
  ).toBe(false);
  // English: no ty or vy to choose, one form, and it may go without one.
  const english = introduceScreen(
    withYourName(draftOf(null, "en"), "Bob", "en"),
    "en",
    en,
  );
  expect(english).toMatchObject({
    askName: "What will you call me?",
    askYou: "And what should I call you?",
    askAddress: null,
    chosen: null,
    traces: ["Buddy for Bob"],
    fixable: false,
    ready: true,
  });
  // English keeps the file's address, which nobody is asked about.
  expect(draftOf(persona({ address: "ty" }), "en").address).toBe("ty");
});

test("his five beats in order, each one idea in his words with its drawing, vy before the choice and ty once chosen (F60's addendum of 2026-10-26)", () => {
  const input = {
    buddyName: "Buddy",
    address: null,
    apps: ["Chat", "Apps", "Automate"],
    automate: "Automate",
  } as const;
  expect(meetBeats).toEqual(["hello", "does", "bots", "memory", "where"]);
  expect(meetQuestionsAt).toBe(5);
  const views = meetBeats.map((_, n) => beatView(n, input, cs));
  expect(views.map((view) => [view.beat, view.progress, view.lines])).toEqual([
    ["hello", "1 z 5", ["Ahoj, já jsem váš Buddy.", "Jsem tu pro vás."]],
    ["does", "2 z 5", ["Zařídím, co potřebujete."]],
    ["bots", "3 z 5", ["Práci rozdám botům a pohlídám je."]],
    [
      "memory",
      "4 z 5",
      ["Pamatuju si, na čem jsme se domluvili a co vám vyhovuje."],
    ],
    [
      "where",
      "5 z 5",
      [
        "Najdete mě tady vpravo dole, v každé aplikaci.",
        "A když budete chtít, i na Telegramu.",
      ],
    ],
  ]);
  // He waves on the first beat only, which has no drawing of its own.
  expect(views.map((view) => view.waves)).toEqual([
    true,
    false,
    false,
    false,
    false,
  ]);
  expect(views[0]?.drawing).toBeNull();
  // Four things he takes care of, true on an Osobní Prostředí without an
  // Organization or a tailnet (no reminder: nothing reaches the person at a
  // time of his choosing there).
  expect(views[1]?.drawing).toEqual({
    kind: "does",
    cards: [
      { icon: "globe", text: "Naplánuju cestu" },
      { icon: "search", text: "Najdu, co hledáte" },
      { icon: "mail", text: "Připravím e-mail" },
      { icon: "file", text: "Shrnu dlouhý text" },
    ],
  });
  expect(views[2]?.drawing).toEqual({
    kind: "bots",
    title: "Automate",
    rows: [
      { task: "Letenky do Lisabonu", status: "Pracuje…", done: false },
      { task: "Shrnutí smlouvy", status: "Hotovo", done: true },
    ],
  });
  expect(views[3]?.drawing).toEqual({
    kind: "memory",
    title: "Brain",
    items: [
      "Faktury do pátku",
      "Stručné odpovědi",
      "Ráno bez porad",
      "Dovolená v srpnu",
    ],
  });
  // Where he is: the Environment's apps as its switch names them, the ones
  // it has, and the phone.
  expect(views[4]?.drawing).toEqual({
    kind: "where",
    apps: ["Chat", "Apps", "Automate"],
    phone: "Telegram",
  });
  expect(beatView(4, { ...input, apps: ["Apps"] }, cs).drawing).toMatchObject({
    apps: ["Apps"],
  });
  // Buddy GEN4 has no Telegram of his own and no bots: his beats are his
  // own (#1137, the guide to Buddy), with no word of either.
  const gen4 = beatsOf(true).map((_, n) =>
    beatView(n, { ...input, telegram: false }, cs),
  );
  expect(gen4.map((view) => view.beat)).not.toContain("where");
  expect(gen4.map((view) => view.beat)).not.toContain("bots");
  expect(JSON.stringify(gen4)).not.toContain("Telegram");
  expect(views[4]?.lines).toHaveLength(2);
  // Once the person chose ty, every line of his says ty.
  const ty = meetBeats.map(
    (_, n) => beatView(n, { ...input, address: "ty" }, cs).lines,
  );
  expect(ty).toEqual([
    ["Ahoj, já jsem tvůj Buddy.", "Jsem tu pro tebe."],
    ["Zařídím, co potřebuješ."],
    ["Práci rozdám botům a pohlídám je."],
    ["Pamatuju si, na čem jsme se domluvili a co ti vyhovuje."],
    [
      "Najdeš mě tady vpravo dole, v každé aplikaci.",
      "A když budeš chtít, i na Telegramu.",
    ],
  ]);
  expect(beatView(1, { ...input, address: "ty" }, cs).drawing).toMatchObject({
    cards: expect.arrayContaining([
      { icon: "search", text: "Najdu, co hledáš" },
    ]),
  });
  // A renamed Buddy says his name; one named Buddy is never "Buddy, váš
  // Buddy", in any case and with spaces around.
  expect(helloLine("Rex", null, cs)).toBe("Ahoj, já jsem Rex, váš Buddy.");
  expect(helloLine("Rex", "ty", cs)).toBe("Ahoj, já jsem Rex, tvůj Buddy.");
  expect(helloLine(" buddy ", "ty", cs)).toBe("Ahoj, já jsem tvůj Buddy.");
  expect(helloLine("", null, cs)).toBe("Ahoj, já jsem váš Buddy.");
  // English: one address, his own words.
  expect(
    meetBeats
      .map((_, n) => beatView(n, { ...input, buddyName: "Rex" }, en))
      .map((view) => [view.progress, ...view.lines]),
  ).toEqual([
    ["1 of 5", "Hi, I'm Rex, your Buddy.", "I'm here for you."],
    ["2 of 5", "I take care of what you need."],
    ["3 of 5", "I hand the work to bots and keep an eye on them."],
    ["4 of 5", "I remember what we agreed on and what you like."],
    [
      "5 of 5",
      "You'll find me here, bottom right, in every app.",
      "And on Telegram too, if you like.",
    ],
  ]);
  // Out of range: the nearest beat.
  expect(beatView(-1, input, cs).beat).toBe("hello");
  expect(beatView(9, input, cs).beat).toBe("where");
  // Czech typesetting: a one-letter word never ends a line on screen.
  expect(keepTogether("přihlaste mě k ChatGPT a v Lazuriu")).toBe(
    "přihlaste mě k\u00a0ChatGPT a\u00a0v\u00a0Lazuriu",
  );
  expect(keepTogether("Najdete mě tady vpravo dole, v každé aplikaci.")).toBe(
    "Najdete mě tady vpravo dole, v\u00a0každé aplikaci.",
  );
});

test("the introduction's way on: Další through the beats, Zpět from the second, the launcher lifted only where he says where he is, Pokračovat only once ty or vy is chosen", () => {
  const proposed = withYourName(draftOf(null, "cs"), "Alena", "cs");
  const way = [0, 1, 2, 3, 4, 5].map((at) => introduceNav(at, proposed, "cs"));
  expect(way).toEqual([
    { back: false, next: "beat", ready: true, spotlight: false },
    { back: true, next: "beat", ready: true, spotlight: false },
    { back: true, next: "beat", ready: true, spotlight: false },
    { back: true, next: "beat", ready: true, spotlight: false },
    { back: true, next: "beat", ready: true, spotlight: true },
    { back: true, next: "confirm", ready: false, spotlight: false },
  ]);
  expect(
    introduceNav(meetQuestionsAt, { ...proposed, address: "ty" }, "cs").ready,
  ).toBe(true);
  // English has nothing to choose.
  expect(introduceNav(meetQuestionsAt, proposed, "en").ready).toBe(true);
});

test("the draft of the names: guessed as the person types, corrected by hand with Opravit, sent with the revision read; ty or vy required in Czech only", () => {
  expect(draftOf(null, "cs")).toEqual({
    buddyName: "Buddy",
    address: null,
    user: { nominative: "", accusative: "", dative: "" },
  });
  expect(draftReady(draftOf(null, "cs"), "cs")).toBe(false);
  const typed = withYourName(draftOf(null, "cs"), "Anna", "cs");
  expect(typed.user).toEqual({
    nominative: "Anna",
    accusative: "Annu",
    dative: "Anně",
  });
  const fixed = withForm(typed, "dative", "Aně");
  expect(fixed.user.dative).toBe("Aně");
  // Every name there, nothing chosen: not yet in Czech, ready in English.
  expect(draftReady(fixed, "cs")).toBe(false);
  expect(draftReady(fixed, "en")).toBe(true);
  const chosen = { ...fixed, address: "vy" as const };
  expect(draftReady(chosen, "cs")).toBe(true);
  // Without a persona every draft is a change; with one, only another value.
  expect(draftChanged(typed, null)).toBe(true);
  const read = persona({ confirmed: true });
  expect(draftChanged(draftOf(read, "cs"), read)).toBe(false);
  expect(
    draftChanged({ ...draftOf(read, "cs"), buddyName: " Rex " }, read),
  ).toBe(false);
  expect(draftChanged({ ...draftOf(read, "cs"), address: "vy" }, read)).toBe(
    true,
  );
  // An unconfirmed persona's proposal is a change until the person chooses.
  const proposal = persona();
  expect(draftChanged(draftOf(proposal, "cs"), proposal)).toBe(true);
  expect(personaBody(chosen, null, true, "cs")).toEqual({
    buddyName: "Buddy",
    address: "vy",
    user: { nominative: "Anna", accusative: "Annu", dative: "Aně" },
    revision: null,
    confirm: true,
  });
  // English: the one form in all three, the file's address kept, and vy
  // where there is none; no confirm from Settings.
  expect(
    personaBody(
      { ...draftOf(read, "en"), user: { ...read.user, nominative: " Bob " } },
      revision,
      false,
      "en",
    ),
  ).toEqual({
    buddyName: "Rex",
    address: "ty",
    user: { nominative: "Bob", accusative: "Bob", dative: "Bob" },
    revision,
  });
  expect(
    personaBody(
      withYourName(draftOf(null, "en"), "Bob", "en"),
      null,
      true,
      "en",
    ).address,
  ).toBe("vy");
  expect(saveLine({ kind: "saved", pending: true }, cs)).toBe(
    "Projeví se, až Buddy dokončí, co právě dělá.",
  );
  expect(saveLine({ kind: "saved", pending: false }, cs)).toBe("Uloženo.");
  expect(saveLine({ kind: "invalid", field: "buddy-name" }, cs)).toBe(
    "Toto jméno nejde použít. Zkuste ho napsat jinak.",
  );
  expect(saveLine({ kind: "invalid", field: "user" }, cs)).toBe(
    "Takhle vaše jméno nejde použít. Zkuste ho napsat jinak.",
  );
  expect(saveLine({ kind: "changed" }, cs)).toBe(
    "Mezitím se tu něco změnilo. Zkontrolujte to a uložte znovu.",
  );
  expect(saveLine({ kind: "failed" }, cs)).toBe(
    "Uložit se nepovedlo. Zkuste to znovu.",
  );
});

test("Nastavení → Buddy, Stav: Pracuje or Buddy teď neběží", () => {
  expect(buddyStateView(null, cs)).toEqual({ tone: "off", word: "Ověřuji…" });
  expect(buddyStateView(works(true), cs)).toEqual({
    tone: "ok",
    word: "Pracuje",
  });
  expect(
    buddyStateView(reading({ state: "unknown", reason: "not-running" }), cs),
  ).toEqual({ tone: "warn", word: "Buddy teď neběží" });
  expect(
    buddyStateView(reading({ state: "unknown", signIn: "unknown" }), cs),
  ).toEqual({ tone: "off", word: "Nepodařilo se ověřit" });
});

test("the first run's fact of Buddy: loading until read; a reading that failed claims nothing of his names", () => {
  expect(buddyFact(null)).toBe("loading");
  expect(buddyFact(works(true))).toEqual({
    signIn: "not-needed",
    confirmed: true,
  });
  // A persona the installer would not take, read: known not confirmed.
  expect(buddyFact(reading({ persona: null }))).toEqual({
    signIn: "not-needed",
    confirmed: false,
  });
  expect(buddyFact(unknownBuddyReading)).toEqual({
    signIn: "unknown",
    confirmed: null,
  });
});

test("his waving figure is the design system's own three frames, pinned by digest, and the page bundles it only for his first beat (F60's addendum of 2026-10-26)", async () => {
  const strip = await readFile(
    join(
      import.meta.dir,
      "..",
      "src",
      "launchpad",
      "images",
      "buddy-wave.webp",
    ),
  );
  // Cut losslessly from the design system's spritesheet (its SHA-256
  // 7bbe0d629ea1e3e65cf24955372b4295f0b25d79afa51242d4cdd5b931e01f0a), row 4,
  // frames 1 to 3: nothing redrawn, so nothing else may stand here.
  expect(createHash("sha256").update(strip).digest("hex")).toBe(
    "61a0c602870fd5146ba1b53b98d3f01a5f00be381d4a094b379e463c9f455e36",
  );
  expect(strip.byteLength).toBe(88_932);
  // A lossless WebP of three 192 × 208 frames side by side.
  expect(strip.subarray(0, 4).toString("latin1")).toBe("RIFF");
  expect(strip.subarray(8, 16).toString("latin1")).toBe("WEBPVP8L");
  const [b1 = 0, b2 = 0, b3 = 0, b4 = 0] = strip.subarray(21, 25);
  expect([
    1 + (b1 | ((b2 & 0x3f) << 8)),
    1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)),
  ]).toEqual([576, 208]);
  const page = await readFile(
    join(import.meta.dir, "..", "src", "launchpad", "index.html"),
    "utf8",
  );
  expect(page).toContain(
    '<div id="buddy-wave-pictures" hidden><img src="./images/buddy-wave.webp" width="576" height="208" alt="" loading="lazy" decoding="async"></div>',
  );
  // Without motion he stands still.
  expect(page).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.buddy-wave img[^}]*animation: none;/,
  );
});

test("Buddy GEN4's six beats: his chats, a thing he hands on, the page he knows, his memory and his signs, in his address (the guide to Buddy)", () => {
  const input = {
    buddyName: "Buddy",
    address: null,
    apps: ["Chat", "Aplikace", "Automatizace"],
    automate: "Automatizace",
    telegram: false,
  } as const;
  expect(beatsOf(true)).toEqual([
    "hello",
    "chats",
    "does",
    "place",
    "memory",
    "signs",
  ]);
  expect(beatsOf(false)).toEqual(meetBeats);
  const views = beatsOf(true).map((_, n) => beatView(n, input, cs));
  expect(views.map((view) => [view.beat, view.progress, view.lines])).toEqual([
    ["hello", "1 z 6", ["Ahoj, já jsem váš Buddy.", "Jsem tu pro vás."]],
    ["chats", "2 z 6", ["Hlídám všechny vaše rozhovory v Chatu."]],
    ["does", "3 z 6", ["Zařídím, co potřebujete."]],
    ["place", "4 z 6", ["Jsem na každé stránce a vím, kde jste."]],
    [
      "memory",
      "5 z 6",
      ["Pamatuju si, na čem jsme se domluvili a co vám vyhovuje."],
    ],
    ["signs", "6 z 6", ["Když vás potřebuji, uvidíte to tady."]],
  ]);
  expect(views[1]?.drawing).toEqual({
    kind: "chats",
    title: "Chat",
    rows: [
      {
        task: "Letenky do Lisabonu",
        state: "finish",
        status: "Pracuje…",
        finished: "Hotovo",
      },
      { task: "Web pro kavárnu", state: "asks", status: "Má otázku" },
      { task: "Faktury za listopad", state: "work", status: "Pracuje…" },
      { task: "Shrnutí smlouvy", state: "done", status: "Hotovo" },
    ],
  });
  expect(views[2]?.drawing).toEqual({
    kind: "handoff",
    ask: "Shrň mi tu smlouvu",
    title: "Chat",
    task: "Shrnutí smlouvy",
    working: "Pracuje…",
    done: "Hotovo",
  });
  expect(views[3]?.drawing).toEqual({
    kind: "place",
    apps: ["Chat", "Aplikace", "Automatizace"],
  });
  // His signs say what his figure says (the shell's own words).
  expect(views[5]?.drawing).toEqual({
    kind: "signs",
    signs: [
      { sign: "waiting", mark: "?", label: "Buddy na vás čeká" },
      { sign: "answered", mark: "", label: "Buddy odpověděl" },
      { sign: "failed", mark: "!", label: "Buddy: něco se nepovedlo" },
    ],
  });
  // Ty once chosen; English has one address.
  expect(
    beatsOf(true).map(
      (_, n) => beatView(n, { ...input, address: "ty" }, cs).lines,
    ),
  ).toEqual([
    ["Ahoj, já jsem tvůj Buddy.", "Jsem tu pro tebe."],
    ["Hlídám všechny tvoje rozhovory v Chatu."],
    ["Zařídím, co potřebuješ."],
    ["Jsem na každé stránce a vím, kde jsi."],
    ["Pamatuju si, na čem jsme se domluvili a co ti vyhovuje."],
    ["Když tě potřebuju, uvidíš to tady."],
  ]);
  expect(beatView(1, input, en).lines).toEqual([
    "I watch over all your chats.",
  ]);
  // His signs in the shell's words, so the guide and his figure agree.
  expect(cs.buddySignWaiting).toBe(shellMessages("cs").buddyWaiting);
  expect(cs.buddySignAnswered).toBe(shellMessages("cs").buddyAnswered);
  expect(cs.buddySignFailed).toBe(shellMessages("cs").buddyFailed);
  expect(en.buddySignWaiting).toBe(shellMessages("en").buddyWaiting);
  expect(en.buddySignAnswered).toBe(shellMessages("en").buddyAnswered);
  expect(en.buddySignFailed).toBe(shellMessages("en").buddyFailed);
});

test("Buddy GEN4's way through: his questions after six beats in the meeting; a tour ends in his window; his launcher rises while his signs show", () => {
  const draft = { ...draftOf(null, "cs"), address: "vy" as const };
  const gen4 = { gen4: true };
  expect(introduceNav(5, draft, "cs", gen4)).toMatchObject({
    next: "beat",
    spotlight: true,
  });
  expect(introduceNav(6, draft, "cs", gen4).next).toBe("confirm");
  expect(introduceNav(3, draft, "cs", gen4).spotlight).toBe(false);
  const tour = { gen4: true, tour: true };
  expect(introduceNav(0, draft, "cs", tour)).toMatchObject({
    back: false,
    next: "beat",
  });
  expect(introduceNav(5, draft, "cs", tour)).toEqual({
    back: true,
    next: "finish",
    ready: true,
    spotlight: true,
  });
  // The older Buddy's way is unchanged.
  expect(introduceNav(4, draft, "cs").spotlight).toBe(true);
  expect(introduceNav(5, draft, "cs").next).toBe("confirm");
});

test("his notices under his signs: one click where the browser is still to ask, and how to turn them off, in Lazurio's vy (Matěj, 2026-11-21)", () => {
  expect(buddyNoticesView("off", cs)).toEqual({
    button: "Zapnout oznámení",
    line: "Vypnout je můžete kdykoli v nabídce u postavičky (Zobrazovat oznámení).",
  });
  expect(buddyNoticesView("on", cs)).toEqual({
    button: null,
    line: "Oznámení jsou zapnutá. Vypnout je můžete v nabídce u postavičky (Zobrazovat oznámení).",
  });
  // The menu's item is named as the shell names it.
  for (const line of [cs.buddyNoticesHowOff, cs.buddyNoticesAreOn])
    expect(line).toContain(shellMessages("cs").buddyNotices);
  for (const line of [en.buddyNoticesHowOff, en.buddyNoticesAreOn])
    expect(line).toContain(shellMessages("en").buddyNotices);
  // Blocked: the shell's own words, which its menu says too.
  expect(buddyNoticesView("blocked", cs).line).toBe(
    shellMessages("cs").buddyNoticesBlocked,
  );
  expect(buddyNoticesView("blocked", en).line).toBe(
    shellMessages("en").buddyNoticesBlocked,
  );
  expect(buddyNoticesView("unsupported", cs)).toEqual({
    button: null,
    line: null,
  });
  expect(buddyNoticesView("off", en).button).toBe("Turn on notifications");
});

test("Buddy GEN4's phone beat: after his signs, only where the page knows his address, which it shows as it is (the product owner, 2026-11-21)", () => {
  const input = {
    buddyName: "Buddy",
    address: null,
    apps: ["Chat"],
    automate: "Automatizace",
    telegram: false,
    buddyHost: "buddy.example.lazurio.io",
  } as const;
  expect(beatsOf(true, true)).toEqual([
    "hello",
    "chats",
    "does",
    "place",
    "memory",
    "signs",
    "phone",
  ]);
  expect(beatsOf(true)).not.toContain("phone");
  const phone = beatView(6, input, cs);
  expect(phone).toMatchObject({
    beat: "phone",
    progress: "7 z 7",
    lines: ["Najdete mě i v telefonu, na této adrese."],
    drawing: { kind: "phone", host: "buddy.example.lazurio.io" },
  });
  expect(beatView(6, { ...input, address: "ty" }, cs).lines).toEqual([
    "Najdeš mě i v telefonu, na této adrese.",
  ]);
  // Without his address: six beats, the last is his signs.
  expect(beatView(6, { ...input, buddyHost: null }, cs).beat).toBe("signs");
  expect(beatView(6, { ...input, buddyHost: null }, cs).progress).toBe("6 z 6");
  const draft = { ...draftOf(null, "cs"), address: "vy" as const };
  // A tour ends on the phone; his launcher still rises on his signs.
  expect(
    introduceNav(6, draft, "cs", { gen4: true, tour: true, phone: true }),
  ).toMatchObject({ next: "finish", spotlight: false });
  expect(
    introduceNav(5, draft, "cs", { gen4: true, tour: true, phone: true }),
  ).toMatchObject({ next: "beat", spotlight: true });
  // The meeting asks his questions after seven beats.
  expect(introduceNav(7, draft, "cs", { gen4: true, phone: true }).next).toBe(
    "confirm",
  );
});

test("the guide's notices reading never takes an unreadable choice as on (review of #1166): it says it does not know and offers the click again", async () => {
  const fail = async (): Promise<"on" | "off"> => {
    throw new Error("The choice was not read");
  };
  const reads: string[] = [];
  const read = (choice: "on" | "off") => async () => {
    reads.push(choice);
    return choice;
  };
  // The browser allows them, the choice cannot be read: not "on".
  expect(await readGuideNoticesState(() => "granted", fail)).toBe("unknown");
  expect(await readGuideNoticesState(() => "default", fail)).toBe("unknown");
  // Read: the shell's own rule.
  expect(await readGuideNoticesState(() => "granted", read("on"))).toBe("on");
  expect(await readGuideNoticesState(() => "granted", read("off"))).toBe("off");
  expect(await readGuideNoticesState(() => "default", read("on"))).toBe("off");
  // No notices, or blocked: no choice needed.
  reads.length = 0;
  expect(await readGuideNoticesState(() => null, read("on"))).toBe(
    "unsupported",
  );
  expect(await readGuideNoticesState(() => "denied", read("on"))).toBe(
    "blocked",
  );
  expect(reads).toEqual([]);
  // Unknown: no claim either way, the menu named, and the click again.
  expect(buddyNoticesView("unknown", cs)).toEqual({
    button: "Zapnout oznámení",
    line: "Nepodařilo se zjistit, jestli jsou oznámení zapnutá. Ověříte to v nabídce u postavičky (Zobrazovat oznámení).",
  });
  expect(cs.buddyNoticesUnknown).toContain(shellMessages("cs").buddyNotices);
  expect(en.buddyNoticesUnknown).toContain(shellMessages("en").buddyNotices);
  expect(cs.buddyNoticesUnknown).not.toContain(cs.buddyNoticesAreOn);
});
