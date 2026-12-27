import { expect, test } from "bun:test";
import { computerInstructions } from "../src/computers/agent-entry";
import { renderBuddyFolder } from "../src/folder/buddy-gen4";
import { deviceAgentRules } from "../src/folder/device-agent";
import { messagesRuleName } from "../src/folder/messages-rule";
import {
  approvalWithSettings,
  messagesApproval,
  messagesApprovalAlways,
  messagesByMandate,
  messagesConsent,
  messagesMandate,
  ownInstructionsAllowed,
} from "../src/folder/own-instructions";
import { githubIdentity } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { buddyPublicationRules } from "../src/folder/render";
import { toolCatalog } from "../src/tools/catalog";
import { compositions } from "./fixtures/folder-compositions";

// Root decision 0233's addendum of 2026-12-24 (Lazurio/LazurioPlatform#1710):
// the person may turn the approval of messages off in Settings. `AGENTS.md` of
// both roles says which state holds and one rule of the manual says what each
// means, so every other text that asks for a consent before a message is sent
// names that rule, and none demands an approved wording on its own. The texts
// are found by what they speak of, not by their sentences, so a new one is
// caught as well.

type Locale = "cs" | "en";
type Line = Readonly<{ file: string; text: string }>;

const speaksOf = {
  cs: [
    /odes[ií]l|odešl|odesl|pos[ií]l|pošl[iu]/i,
    /zpráv|e-?mail|pošt|WhatsApp|koncept/i,
    /souhlas|schvál|dovol|výslovn|pokyn|jen koncept|neodesl|neposíl|„Publikuj“/i,
  ],
  en: [
    /\bsen[dt]\b|\bsending\b|\bsends\b/i,
    /messag|e-?mail|\bmail\b|WhatsApp|draft/i,
    /consent|approv|allow|explicit|instruction|drafts? only|unsent|do not send|“Publish”/i,
  ],
} as const;
const namesTheRule = {
  cs: new RegExp(`pravidl[oa] ${messagesRuleName.cs}`),
  en: new RegExp(`rule ${messagesRuleName.en}`),
} as const;

/** Texts that keep their own rule, each found by a word of its own. */
const exceptions: readonly Readonly<{ why: string; mark: RegExp }>[] = [
  {
    why: "the rule itself",
    mark: /^(?:- \*\*(?:Zprávy lidem|Messages to people)\.\*\*| {2}- \*\*)/,
  },
  {
    why: "a message to another thread is no message to a person",
    mark: /Jiným vláknům zprávy|Send other threads|t3 thread send/,
  },
  {
    why: "the question about publishing changes, written as a message",
    mark: /Blok zůstává textem zprávy|blok zůstává textem zprávy/,
  },
  {
    why: "an external platform's own rules on automation come first",
    mark: /Cizí platformy|Other platforms/,
  },
  { why: "Teams is read only, nothing can be sent", mark: /joinUrl/ },
  {
    why: "a Module's application publishes on “Publikuj” alone",
    mark: /registerAgentTools/,
  },
  {
    why: "a request to the Admin is an issue, not a message",
    mark: /gh issue create/,
  },
  {
    why: "the person sends the registration of a key on its page themselves",
    mark: /K registraci připrav jen veřejný klíč/,
  },
  {
    why: "the Control Plane carries only what the user is to approve",
    mark: /control_plane_publish/,
  },
];

const lines = (file: string, text: string): Line[] =>
  text.split("\n").map((line) => ({ file, text: line }));
const missing = (locale: Locale, all: readonly Line[]) =>
  all.filter(
    ({ text }) =>
      speaksOf[locale].every((word) => word.test(text)) &&
      !namesTheRule[locale].test(text) &&
      !exceptions.some(({ mark }) => mark.test(text)),
  );

// "Only" or "exactly" what the person approved, said without a condition.
const demands = {
  cs: /(?:\bjen\b|\bpouze\b|právě|přesně|přesném).*schváli/i,
  en: /(?:\bonly\b|\bexact(?:ly)?\b).*\bapproved\b/i,
} as const;
const conditional = {
  cs: /\b(?:když|kde|pokud|jestli)/i,
  en: /\b(?:when|where|if|unless)\b/i,
} as const;
const contradictions = (locale: Locale, all: readonly Line[]) =>
  all
    .filter(({ text }) => !exceptions.some(({ mark }) => mark.test(text)))
    .flatMap(({ file, text }) =>
      text.split(/[.;:]\s/).map((sentence) => ({ file, text: sentence })),
    )
    .filter(
      ({ text }) =>
        demands[locale].test(text) &&
        (speaksOf[locale][0].test(text) || speaksOf[locale][1].test(text)) &&
        !conditional[locale].test(text),
    );

// Sending under the words of a Publication or an own order to wait, in one
// sentence, even where the same line also names the rule: two rules for one
// message (the review of 5d17dc89 found it in the computer's server, wacli
// and gogcli). Sending a form or an invitation is no message.
const sends = {
  cs: /odes[ií]l|odešl|odesl/i,
  en: /\bsen[dt]\b|\bsending\b|\bsends\b/i,
} as const;
const noMessage = {
  cs: /odeslání formuláře|odeslání pozvánky/gi,
  en: /sending (?:a form|an invitation)|sends invitations|send them the item's `webUrl`/gi,
} as const;
// A bare sending beside a consent, without a word of a message: a reader
// takes it for a message as well.
const bareSending = {
  cs: /odeslání/i,
  en: /\ba sending\b|\bsending\b/i,
} as const;
const askedConsent = { cs: /souhlas/i, en: /consent/i } as const;
const barelySent = (locale: Locale, all: readonly Line[]) =>
  all.filter(
    ({ text }) =>
      !namesTheRule[locale].test(text) &&
      !exceptions.some(({ mark }) => mark.test(text)) &&
      bareSending[locale].test(text.replace(noMessage[locale], "")) &&
      askedConsent[locale].test(text),
  );
const ownOrder = {
  cs: /výslovn\S* (?:pokyn|souhlas|„Publikuj“)|nedokončen|(?:je|jsou) Publikac/i,
  en: /explicit (?:instruction|consent|“Publish”)|unfinished|(?:is|are) (?:a )?Publication/i,
} as const;
const secondRules = (locale: Locale, all: readonly Line[]) =>
  all
    .filter(({ text }) => !exceptions.some(({ mark }) => mark.test(text)))
    .flatMap(({ file, text }) =>
      text.split(/\.\s/).map((sentence) => ({ file, text: sentence })),
    )
    .filter(
      ({ text }) =>
        sends[locale].test(text.replace(noMessage[locale], "")) &&
        ownOrder[locale].test(text),
    );

test("the search finds an own order beside the rule: the sentences the review of 5d17dc89 returned", () => {
  const found = {
    cs: [
      `Odeslání, zveřejnění, platba nebo smazání jsou Publikace: v Outlooku a podobných aplikacích připrav koncept a odešli až na výslovný pokyn; e-mail a zprávu řídí pravidlo ${messagesRuleName.cs}.`,
      `Odeslání zprávy je Publikace: práci připrav a nech ji nedokončenou; výslovné „Publikuj“ uživatele k ní je plný mandát k jejímu dokončení. Zprávu řídí pravidlo ${messagesRuleName.cs}.`,
      `Odeslání pošty: připrav ji a nech ji nedokončenou; řídí ji pravidlo ${messagesRuleName.cs}.`,
    ],
    en: [
      `Sending, publishing, paying or deleting is Publication: prepare a draft and send it on explicit instruction; an e-mail and a message follow the rule ${messagesRuleName.en}.`,
      `Sending a message is a Publication: prepare the work and leave it unfinished. A message follows the rule ${messagesRuleName.en}.`,
      `Sending mail waits for the user's explicit “Publish”; it follows the rule ${messagesRuleName.en}.`,
    ],
  };
  for (const locale of ["cs", "en"] as const)
    for (const text of found[locale])
      expect(secondRules(locale, lines("old", text)), text).toHaveLength(1);
});

const isCore = ({ file }: Line) => /^(?:buddy\/)?AGENTS\.md$/.test(file);

/** Every generated text of both homes, with the switch on or off. */
function rendered(off: boolean): Record<Locale, Line[]> {
  const all: Record<Locale, Map<string, Line>> = {
    cs: new Map(),
    en: new Map(),
  };
  for (const composition of compositions()) {
    const { locale } = composition.profile;
    const consent = off
      ? { ...composition, messagesWithoutApproval: true as const }
      : composition;
    const outputs: Record<string, string> = { ...renderOutputs(consent) };
    if (composition.preset === "hosted-personal")
      for (const [path, text] of Object.entries(
        renderBuddyFolder(consent, "buddy"),
      ))
        outputs[`buddy/${path}`] = text;
    if (messagesByMandate(composition.preset))
      for (const [path, text] of Object.entries(
        renderBuddyFolder(consent, "employee"),
      ))
        outputs[`buddy/${path}`] = text;
    // Whether the consent holds is said by the AGENTS.md alone.
    const given =
      off && ownInstructionsAllowed(composition.preset, composition.machine);
    for (const [path, text] of Object.entries(outputs)) {
      if (isCore({ file: path, text })) {
        // Both files say the state in the same words, and the state alone.
        const here = ownInstructionsAllowed(
          composition.preset,
          composition.machine,
        );
        expect(text.includes(messagesConsent[locale])).toBe(given);
        expect(text.includes(messagesApproval[locale])).toBe(here && !given);
        expect(text.includes(messagesMandate[locale])).toBe(
          messagesByMandate(composition.preset) &&
            githubIdentity(composition.preset, composition.machine) !== "none",
        );
      }
      const listed = lines(path, text);
      // The base rules on Publication hold as they stand; where they are
      // repeated outside AGENTS.md, the rule stands right behind them.
      const base = buddyPublicationRules.map((rule) => rule[locale]);
      const last = listed.findIndex(({ text }) => text === base.at(-1));
      if (last >= 0 && !isCore({ file: path, text }))
        expect(listed[last + 1]?.text, path).toContain(
          `**${messagesRuleName[locale].slice(1, -1)}.**`,
        );
      // In AGENTS.md the sentence on messages is the rule itself.
      const rules = [
        messagesApproval,
        messagesApprovalAlways,
        messagesConsent,
        messagesMandate,
      ].map((rule) => rule[locale]);
      for (const line of listed.filter(
        ({ text }) =>
          !base.includes(text) &&
          !(
            isCore({ file: path, text }) &&
            rules.some((rule) => text.startsWith(rule))
          ),
      ))
        all[locale].set(`${path}\n${line.text}`, line);
    }
  }
  return { cs: [...all.cs.values()], en: [...all.en.values()] };
}

for (const off of [false, true]) {
  const all = rendered(off);
  for (const locale of ["cs", "en"] as const)
    test(`approval ${off ? "off" : "on"}, ${locale}: every text that asks for a consent to send a message names the one rule, and none demands an approved wording regardless`, () => {
      const texts = [
        ...all[locale],
        ...lines(
          "device kit",
          deviceAgentRules.map((rule) => rule[locale]).join("\n"),
        ),
        ...lines("computer", computerInstructions("PC")).filter(
          ({ text }) => text.startsWith("(") === (locale === "en"),
        ),
      ];
      expect(
        missing(
          locale,
          texts.filter((line) => !isCore(line)),
        ),
      ).toEqual([]);
      expect(contradictions(locale, texts)).toEqual([]);
      expect(secondRules(locale, texts)).toEqual([]);
      expect(barelySent(locale, texts)).toEqual([]);
      // The search really reaches the places it is there for.
      for (const place of [
        "/me/messages/",
        "`wacli`",
        "`gogcli`",
        "`executor`",
        "`composio`",
        "Outlook",
      ])
        expect(
          texts.some(
            ({ text }) =>
              text.includes(place) && namesTheRule[locale].test(text),
          ),
          place,
        ).toBe(true);
    });
}

test("the rule says both states, keeps an approved wording in each, and an Environment without the switch says it has none", () => {
  const states = {
    cs: [/\*\*Schvalování zapnuté\*\*/, /\*\*Schvalování vypnuté:\*\*/],
    en: [/\*\*Approval on\*\*/, /\*\*Approval off:\*\*/],
  };
  const unchanged = {
    cs: /schváli[^.]*(?:beze změny|právě to)|jen to, co schválil/,
    en: /approved[^.]*(?:unchanged|exactly that)|only what they approved/,
  };
  for (const composition of compositions()) {
    const { locale } = composition.profile;
    const manual = renderOutputs(composition)["manual/working-here.md"] ?? "";
    const rules = manual.split("\n");
    const start = rules.filter((line) =>
      line.startsWith(`- **${messagesRuleName[locale].slice(1, -1)}.**`),
    );
    expect(start).toHaveLength(1);
    const allowed = ownInstructionsAllowed(
      composition.preset,
      composition.machine,
    );
    const said = states[locale].flatMap((state) =>
      rules.filter((line) => state.test(line)),
    );
    expect(said).toHaveLength(allowed ? 2 : 0);
    if (messagesByMandate(composition.preset)) continue;
    for (const line of allowed ? said : start)
      expect(line).toMatch(unchanged[locale]);
    expect(messagesConsent[locale]).toMatch(unchanged[locale]);
  }
});

test("without the switch the approval is always on: a permission given in advance sends no wording the user did not see", () => {
  const advance = {
    cs: /(?:Dovolení Publikace|Souhlas) předem (?:schválení znění nenahrazuje|nestačí)/,
    en: /Permission for Publication given in advance does not replace|Advance consent isn't enough/,
  };
  const presets = new Set<string>();
  for (const composition of compositions()) {
    const { locale } = composition.profile;
    const { preset, machine } = composition;
    if (messagesByMandate(preset)) continue;
    const outputs = renderOutputs(composition);
    const said = (path: "AGENTS.md" | "manual/working-here.md") =>
      (outputs[path] ?? "").split("\n").filter((l) => advance[locale].test(l));
    // Both states of the switch live in the same rule of the manual.
    expect(said("manual/working-here.md")).toHaveLength(1);
    if (ownInstructionsAllowed(preset, machine)) continue;
    presets.add(preset);
    const inAgents = said("AGENTS.md");
    // A public Environment sends nothing.
    expect(inAgents).toHaveLength(
      githubIdentity(preset, machine) === "none" ? 0 : 1,
    );
  }
  for (const preset of ["team", "sensitive"])
    expect([...presets]).toContain(`hosted-organization-${preset}`);
});

test("with automations a mandate a person recorded for messages is enough and a general permission in advance is not, for bots and for the AI Employee's Buddy; no bot records one itself", () => {
  // Each side in both files; the manual says the scope and the earlier ones.
  const sides = {
    cs: {
      core: [
        /Zprávy lidem posílej bez schválení jen v mezích pověření, které ti pro zprávy výslovně zapsal člověk\. Pověření si nikdy nezapisuj sám\./,
        /Obecný souhlas ani „rovnou to pošli“ v zadání úlohy nestačí jako pověření/,
        /Pokud pověření zprávu nepokrývá, pošli ji jen v přesném znění, které uživatel schválil/,
      ],
      manual: [
        /bez schválení znění odešli zprávu, jen když ti to člověk pro zprávy výslovně zapsal.* a jen v rozsahu, který zápis říká/,
        /Pověření zapsaná dřív platí dál/,
        /Co pověření není:\*\* Publikace dovolená předem/,
        /Pověření si nikdy sám nezapisuj, nerozšiřuj ani neobnovuj/,
      ],
    },
    en: {
      core: [
        /Send messages to people without approval only within the scope of a mandate a person explicitly recorded for you to send messages\. Never record a mandate yourself\./,
        /Neither general consent nor “send it now” in a task counts as a mandate/,
        /If no mandate covers the message, send only the exact words the user approved/,
      ],
      manual: [
        /send a message without an approved wording only when a person explicitly recorded that for you and for messages.* and only within the scope the record states/,
        /Mandates recorded earlier stay valid/,
        /What is no mandate:\*\* a Publication allowed in advance/,
        /Never record, widen or renew a mandate yourself/,
      ],
    },
  } as const;
  const presets = new Set<string>();
  let read = 0;
  for (const composition of compositions()) {
    const { locale } = composition.profile;
    const { preset, machine } = composition;
    const outputs = renderOutputs(composition);
    const manual = outputs["manual/working-here.md"] ?? "";
    if (!messagesByMandate(preset)) {
      for (const text of Object.values(outputs))
        expect(text).not.toContain(messagesMandate[locale]);
      expect(manual).not.toMatch(sides[locale].manual[0]);
      continue;
    }
    presets.add(preset);
    for (const side of sides[locale].manual) expect(manual).toMatch(side);
    if (githubIdentity(preset, machine) === "none") continue;
    read += 1;
    for (const text of [
      outputs["AGENTS.md"],
      renderBuddyFolder(composition, "employee")["AGENTS.md"],
    ])
      for (const side of sides[locale].core) expect(text).toMatch(side);
  }
  expect([...presets]).toEqual(["hosted-organization-steward"]);
  expect(read).toBeGreaterThan(1);
});

// Texts on every write of a connected application say what may go through, so
// a message the rule allows has to be among it: with the approval off or
// within a recorded mandate it needs no consent of its own (the review of
// 7aab1564).
test("Executor's approval accepts a message the one rule allows, declines one it does not, and keeps the rule of the other writes", () => {
  const approval = {
    cs: /^- \*\*Schválení v Executoru\.\*\* .*Potvrď je \(`resume` s `accept`\) jen (.*); jinak je odmítni \(`decline`\)(.*)\.$/,
    en: /^- \*\*Approvals in Executor\.\*\* .*Accept them \(`resume` with `accept`\) only (.*); otherwise decline them \(`decline`\)(.*)\.$/,
  };
  const allowed = {
    cs: /u zprávy člověku, kterou povoluje pravidlo „Zprávy lidem“ \(([^)]*)\)/,
    en: /for a message to a person that the rule “Messages to people” allows \(([^)]*)\)/,
  };
  const others = {
    cs: [
      /^u kroku, který práci jen připraví \(/,
      /, nebo u jiné Publikace, ke které máš souhlas uživatele \(i daný předem a neodvolaný\)$/,
    ],
    en: [
      /^for a step that only prepares the work \(/,
      /, or for another Publication you have the user's consent to \(also given in advance and not taken back\)$/,
    ],
  };
  const declined = {
    cs: ", i zprávu, kterou pravidlo nepovoluje",
    en: ", a message the rule does not allow included",
  };
  // What allows a message differs: a mandate only with automations, the switch
  // only where Settings has it.
  const wording = {
    cs: "když má schválené znění",
    en: "when its wording is approved",
  };
  const mandate = {
    cs: " nebo pro ni platí zapsané pověření",
    en: " or a recorded mandate covers it",
  };
  const off = {
    cs: " nebo je schvalování vypnuté v Nastavení",
    en: " or the approval is turned off in Settings",
  };
  const presets = new Set<string>();
  for (const { preset, machine, profile, ...rest } of compositions()) {
    const { locale } = profile;
    const line = (
      renderOutputs({ preset, machine, profile, ...rest })[
        "manual/working-here.md"
      ] ?? ""
    )
      .split("\n")
      .find((text) =>
        /^- \*\*(?:Schválení v|Approvals in) Executor/.test(text),
      );
    if (line === undefined) continue;
    presets.add(preset);
    const [, accepts = "", declines] = approval[locale].exec(line) ?? [];
    expect(allowed[locale].exec(accepts)?.[1]).toBe(
      wording[locale] +
        (messagesByMandate(preset)
          ? mandate[locale]
          : ownInstructionsAllowed(preset, machine)
            ? off[locale]
            : ""),
    );
    for (const other of others[locale]) expect(accepts).toMatch(other);
    expect(declines).toBe(declined[locale]);
  }
  for (const preset of [
    "local",
    "hosted-personal",
    "hosted-organization-personal",
    "hosted-organization-team",
    "hosted-organization-steward",
  ])
    expect([...presets]).toContain(preset);
});

test("every tool whose usage calls a write a Publication names the one rule on messages, in both languages", () => {
  const publication = {
    cs: /Publikac|„Publikuj“/,
    en: /Publication|“Publish”/,
  };
  for (const locale of ["cs", "en"] as const) {
    const writing = toolCatalog.flatMap(({ name, activation }) => {
      const usage = activation?.usage[locale] ?? "";
      return publication[locale].test(usage) ? [{ name, usage }] : [];
    });
    expect(writing.map(({ name }) => name)).toContain("bitwarden");
    for (const { name, usage } of writing)
      expect(usage, name).toMatch(namesTheRule[locale]);
  }
});

test("no closed list shuts out by silence a message the one rule allows", () => {
  const closed = {
    cs: [
      [
        /^- \*\*Zápis je Publikace\.\*\*/,
        /; jen zprávu člověku řídí pravidlo „Zprávy lidem“/,
      ],
      [
        /^- \*\*Zadání z Lazuria\.\*\*/,
        /Publikaci \(zprávu člověku jen tehdy, když to chce pravidlo „Zprávy lidem“\)/,
      ],
      [
        /[Pp]ublikuješ jen v mandátu/,
        /^- Mimo zprávy lidem publikuješ jen v mandátu/,
      ],
    ],
    en: [
      [
        /^- \*\*A write is a Publication\.\*\*/,
        /; only a message to a person follows the rule “Messages to people”/,
      ],
      [
        /^- \*\*Tasks from Lazurio\.\*\*/,
        /Publication \(a message to a person only when the rule “Messages to people” asks for it\)/,
      ],
      [
        /[Yy]ou publish only within the mandate/,
        /^- Outside messages to people, you publish only within the mandate/,
      ],
    ],
  } as const;
  const texts = rendered(false);
  for (const locale of ["cs", "en"] as const)
    for (const [list, message] of closed[locale]) {
      const said = texts[locale].filter(({ text }) => list.test(text));
      expect(said.length, String(list)).toBeGreaterThan(0);
      for (const { text } of said) expect(text).toMatch(message);
    }
});

test("a scheduled task that meets the approval prepares the wording, says in its thread that it waits, and points to Settings where there is the switch", () => {
  const task = {
    cs: /Naplánovaná úloha neschválenou zprávu neodešle ani tiše neskončí: připraví znění a ve svém vlákně řekne, že čeká na schválení(, s odkazem na Nastavení)?\./,
    en: /A scheduled task neither sends an unapproved message nor ends silently: it prepares the wording and says in its thread that it waits for approval(, with the link to Settings)?\./,
  };
  // It belongs to the approval: not to the consent, and with automations only
  // to a message no mandate covers.
  const place = {
    cs: /Schvalování zapnuté|vždy zapnuté|Bez pověření si nech znění schválit\. Naplánovaná/,
    en: /Approval on|always on|Without a mandate have the wording approved\. A scheduled/,
  };
  for (const composition of compositions()) {
    const { locale } = composition.profile;
    const said = (renderOutputs(composition)["manual/working-here.md"] ?? "")
      .split("\n")
      .filter((line) => task[locale].test(line));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(place[locale]);
    expect(task[locale].exec(said[0] ?? "")?.[1] !== undefined).toBe(
      ownInstructionsAllowed(composition.preset, composition.machine),
    );
  }
});

test("no exception outlives the text it was made for", () => {
  const { cs, en } = rendered(false);
  for (const { why, mark } of exceptions)
    expect(
      [...cs, ...en].some(({ text }) => mark.test(text)),
      why,
    ).toBe(true);
});

// The consent given in advance and the approval of messages stood side by
// side in AGENTS.md, and an agent took the first as leave to send: a scheduled
// task whose text said "send it straight away" sent its message with the
// approval on (#1715). So whatever grants something on a consent given in
// advance keeps messages to people out of it, by the words itself or because it
// speaks of a merge alone.
const advanceConsent = {
  cs: [/předem/i, /souhlas|dovol|Publikac/i],
  en: [/\bin advance\b|\badvance consent\b/i, /consent|permission|allow/i],
} as const;
const keepsMessagesOut = {
  cs: /pro zprávy lidem platí jen jejich pravidlo|kromě zpráv lidem|jin(?:ou|é) (?:předem dovolenou )?Publikac|(?:nestačí|nenahrazuje)|Co pověření není/i,
  en: /for messages to people, use only the message rule|except for messages to people|another Publication|(?:isn't enough|does not replace)|What is no mandate/i,
} as const;
const mergeAlone = {
  cs: /merg|Publikaci změn z pull requestu/i,
  en: /merg|Publish the changes in the pull request/i,
} as const;
// "Beforehand" about something else than a consent.
const noAdvanceConsent =
  /které jsi předem otevřel|předem potvrď s uživatelem|created in advance/;
const advanceForMessages = (locale: Locale, all: readonly Line[]) =>
  all.filter(
    ({ text }) =>
      advanceConsent[locale].every((word) => word.test(text)) &&
      !noAdvanceConsent.test(text) &&
      !keepsMessagesOut[locale].test(text) &&
      !mergeAlone[locale].test(text),
  );

test("a consent given in advance never reaches messages to people: the search finds the sentence of #1715 and nothing in any generated text", () => {
  const old = {
    cs: "- Když ti uživatel Publikaci dovolí předem, na začátku úkolu nebo pro celé vlákno, publikuješ po dokončení sám a znovu se neptáš.",
    en: "- If the user allows Publication in advance, at the start of a task or for the whole thread, publish on your own when you're done and don't ask again.",
  };
  const read = { cs: new Set<string>(), en: new Set<string>() };
  for (const locale of ["cs", "en"] as const)
    expect(advanceForMessages(locale, lines("old", old[locale]))).toHaveLength(
      1,
    );
  for (const composition of compositions())
    for (const off of [false, true]) {
      const { locale } = composition.profile;
      const source = off
        ? { ...composition, messagesWithoutApproval: true as const }
        : composition;
      const files: Record<string, string> = { ...renderOutputs(source) };
      for (const [preset, profile] of [
        ["hosted-personal", "buddy"],
        ["hosted-organization-steward", "employee"],
      ] as const)
        if (composition.preset === preset)
          for (const [path, text] of Object.entries(
            renderBuddyFolder(source, profile),
          ))
            files[`buddy/${path}`] = text;
      for (const [path, text] of Object.entries(files)) {
        const all = lines(path, text);
        expect(advanceForMessages(locale, all)).toEqual([]);
        for (const line of all)
          if (advanceConsent[locale].every((word) => word.test(line.text)))
            read[locale].add(path);
        // Where the advance stands in AGENTS.md, the rule it leaves messages
        // to stands there as well, in full: an agent rarely opens the manual.
        const advance = buddyPublicationRules[2]?.[locale] ?? "";
        if (isCore({ file: path, text }) && text.includes(advance)) {
          expect(advance).toMatch(keepsMessagesOut[locale]);
          expect(
            [
              messagesApproval,
              messagesApprovalAlways,
              messagesConsent,
              messagesMandate,
            ].filter((rule) => text.includes(rule[locale])),
          ).toHaveLength(1);
        }
      }
    }
  for (const locale of ["cs", "en"] as const)
    for (const path of [
      "AGENTS.md",
      "buddy/AGENTS.md",
      "manual/working-here.md",
      ".agents/skills/new-module/SKILL.md",
    ])
      expect([...read[locale]]).toContain(path);
});

test("each rule that asks for an approval says on its own that a consent given in advance is not enough, also in a scheduled task, and what to do then", () => {
  const says = {
    cs: [
      /nestačí/,
      /(?:zadání|naplánované) (?:naplánované )?úlo(?:hy|ze)/,
      /ukaž ve vlákně adresáta a přesné znění.*napiš, že čekáš na schválení/,
    ],
    en: [
      /(?:isn't enough|counts as a mandate)/,
      /in a (?:scheduled )?task|a scheduled task says/,
      /show the recipient and exact (?:text|wording) in the thread(?:,| and) say you're waiting for approval/,
    ],
  };
  for (const rule of [
    messagesApproval,
    messagesApprovalAlways,
    messagesMandate,
  ])
    for (const locale of ["cs", "en"] as const)
      for (const part of says[locale]) expect(rule[locale]).toMatch(part);
  // Only the user turns it off, and the agent names where.
  expect(approvalWithSettings(undefined).cs).toContain(
    "Nastavení, kde ho smí vypnout jen",
  );
  expect(approvalWithSettings(undefined).en).toContain(
    "Settings, where only the user can",
  );
});
