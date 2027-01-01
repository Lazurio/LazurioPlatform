import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type MachineBinding,
  parseMachineBinding,
  parseMachineEntry,
} from "../src/folder/machine-binding";
import { shellDocument } from "../src/launchpad/shell-document";
import { machineBinding } from "../src/machine/binding";
import { parseMachineContext } from "../src/machine/context";
import type { Store } from "../src/shell/account";
import {
  type BuddyBubbleModel,
  type BuddyMeeting,
  buddyLayoutKey,
  buddyMeeting,
  buddyReadyMs,
  createBuddyBubble,
} from "../src/shell/buddy-bubble";
import { buddyMenuPlace } from "../src/shell/buddy-element";
import * as protocol from "../src/shell/buddy-protocol";
import {
  acceptBuddyContext,
  type BuddyContext,
  type BuddyContextFacts,
  type BuddyFrameWindow,
  buddyContext,
  buddyFrameAttributes,
  buddyVectorsSchema,
  createBuddyContextSender,
  parseBuddyContext,
} from "../src/shell/buddy-protocol";
import {
  buddyBubbleCss,
  buddyLauncherFigure,
  buddyLauncherOffset,
  buddyLauncherSize,
} from "../src/shell/buddy-styles";
import {
  isBuddysOwnPage,
  isShellBuddyOrigin,
  parseShell,
  parseShellAccount,
  type Shell,
  type ShellAccount,
  type ShellBuddySignal,
  type ShellEnvironmentKind,
} from "../src/shell/contract";
import {
  createGuide,
  type GuideActions,
  type GuideEvent,
  type GuideView,
} from "../src/shell/guide";
import { principleIds } from "../src/shell/guide-content";
import { shellElementInterface } from "../src/shell/interface";
import { mergeAccount, mergedBuddy } from "../src/shell/merge";
import { shellMessages } from "../src/shell/messages";
import { createShellState } from "../src/shell/state";
import { accountDocument } from "./fixtures/account-document";
import {
  describeVectors,
  readVectorFiles,
} from "./fixtures/browser-contract-vectors";
import {
  binding,
  bindings,
  entries,
  personalWithEntry,
  withBuddy as withHandoverBuddy,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";

// Buddy's bubble, the shell's side (decision F60; root decision 0210 point
// 8, plan DEV-6676 P3, the contract of drafts/buddy-web-v1 sections 1 to 3):
// the optional `buddy: {origin}` of `lazurio.shell.v1` and
// `lazurio.account.v1` and how the page merges them, the Launchpad of an
// Osobní Prostředí that names it from its hosted entry, the protocol
// `lazurio.buddy.*` v1 between the host and Buddy's frame with its vectors,
// and `<lazurio-buddy>`'s bubble over a faked page: the launcher only with
// Buddy's origin, the frame made at the first open with exactly its
// attributes, the panel and full screen, the frame's requests, the context
// and the guide's receiver. Example names only.

const buddy = "https://buddy.ada.lazurio.io";

// The vectors: every case of `buddy-vectors/v1/` through the runner of
// decision F50, which Buddy's frame runs against the same files.
const vectorDirectory = join(
  import.meta.dir,
  "..",
  "src",
  "shell",
  "buddy-vectors",
  "v1",
);
const files = readVectorFiles(vectorDirectory);
describeVectors(files, { pure: protocol, node: {} });

test("the vector files are this contract's, and every export of the protocol has a case", () => {
  expect(files.map((file) => [file.schema, file.contract])).toEqual([
    [buddyVectorsSchema, "buddy-protocol"],
  ]);
  const called = new Set(
    files.flatMap((file) => file.cases.map((entry) => entry.call)),
  );
  // The builder and the sender take a parsed document and windows, so
  // their cases are below.
  const below = new Set([
    "buddyContext",
    "buddyContextKind",
    "createBuddyContextSender",
    "createBuddyLayoutSender",
    "createBuddyShownSender",
    "parseBuddyContext",
  ]);
  for (const name of Object.keys(protocol))
    if (!below.has(name))
      expect({ name, case: called.has(name) }).toEqual({ name, case: true });
});

// ---- The documents --------------------------------------------------------

/** A shell document of one Environment of `kind`, as its Launchpad
 * produces it. */
function documentOf(
  kind: ShellEnvironmentKind,
  extra: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  const personal = kind === "personal";
  const id = personal
    ? "ada"
    : kind === "workstation"
      ? "local"
      : "vm-03.example";
  return {
    schema: "lazurio.shell.v1",
    locale: "cs",
    current: id,
    operator: { initials: "A", login: "ada", avatar: null },
    environments: [
      {
        id,
        label: kind === "team" ? "Sales" : null,
        kind,
        organizations: personal ? [] : ["example"],
        assignee: kind === "work" ? "ada" : null,
        apps:
          kind === "workstation"
            ? { apps: "/", chat: null, automate: null }
            : {
                apps: `https://launchpad.${id}.lazurio.io/`,
                chat: `https://t3code.${id}.lazurio.io/`,
                automate: `https://mausbot.${id}.lazurio.io/`,
              },
      },
    ],
    organizations: personal
      ? []
      : [
          {
            slug: "example",
            name: "Example Works",
            avatar: null,
            dashboard: "https://dashboard.lazurio.ai/orgs/example",
          },
        ],
    dashboard: "https://dashboard.lazurio.ai/home",
    account: "https://dashboard.lazurio.ai/settings/account",
    addOrganization: null,
    ...extra,
  };
}

function shellOf(
  kind: ShellEnvironmentKind,
  extra: Readonly<Record<string, unknown>> = {},
): Shell {
  const shell = parseShell(documentOf(kind, extra));
  if (shell === null) throw new Error("The fixture is a valid document");
  return shell;
}

function accountOf(
  extra: Readonly<Record<string, unknown>> = {},
): ShellAccount {
  const account = parseShellAccount(accountDocument(extra));
  if (account === null) throw new Error("The fixture is a valid account");
  return account;
}

test("Buddy's origin: exactly https://buddy.<slug>.lazurio.io", () => {
  expect(isShellBuddyOrigin(buddy)).toBe(true);
  expect(isShellBuddyOrigin("https://buddy.a-b.lazurio.io")).toBe(true);
  for (const refused of [
    "http://buddy.ada.lazurio.io",
    "https://buddy.ada.lazurio.io/",
    "https://buddy.ada.lazurio.io:8443",
    "https://buddy.Ada.lazurio.io",
    "https://buddy.vm-01.example.lazurio.io",
    "https://launchpad.ada.lazurio.io",
    "https://buddy.ada.lazurio.ai",
    "https://buddy.ada.lazurio.io.evil.example",
    "https://buddy.-ada.lazurio.io",
    "https://x@buddy.ada.lazurio.io",
    "https://buddy.ada.lazurio.io/?x",
    "",
    null,
    42,
  ])
    expect({ refused, accepted: isShellBuddyOrigin(refused) }).toEqual({
      refused,
      accepted: false,
    });
});

test("the shell document names Buddy only on his own Osobní Prostředí; anything else is no document", () => {
  const own = shellOf("personal", { buddy: { origin: buddy } });
  expect(own.buddy).toEqual({ origin: buddy });
  // Absent or null: none, as before.
  expect(Object.hasOwn(shellOf("personal"), "buddy")).toBe(false);
  expect(Object.hasOwn(shellOf("personal", { buddy: null }), "buddy")).toBe(
    false,
  );
  // A member a later release adds to it is ignored.
  expect(
    shellOf("personal", { buddy: { origin: buddy, later: 1 } }).buddy,
  ).toEqual({ origin: buddy });
  for (const [kind, value] of [
    // Another Environment's Buddy, and an origin that is no Buddy's.
    ["personal", { origin: "https://buddy.bob.lazurio.io" }],
    ["personal", { origin: "https://launchpad.ada.lazurio.io" }],
    ["personal", { origin: "http://buddy.ada.lazurio.io" }],
    ["personal", {}],
    ["personal", buddy],
    // A work, Team or Automated Environment, or your computer, never names
    // one itself: the account does.
    ["work", { origin: buddy }],
    ["team", { origin: buddy }],
    ["automated", { origin: buddy }],
    ["workstation", { origin: buddy }],
  ] as const)
    expect({
      kind,
      value,
      parsed: parseShell(documentOf(kind, { buddy: value })),
    }).toEqual({ kind, value, parsed: null });
  // A page that belongs to no Environment carries none, not even null.
  const dashboard = { ...documentOf("work"), current: null };
  expect(parseShell(dashboard)).not.toBeNull();
  expect(parseShell({ ...dashboard, buddy: null })).toBeNull();
  expect(parseShell({ ...dashboard, buddy: { origin: buddy } })).toBeNull();
});

test("the account names Buddy of a personal Environment it lists; anything else is no account", () => {
  expect(accountOf({ buddy: { origin: buddy } }).buddy).toEqual({
    origin: buddy,
  });
  // In another network only as `true`; anything else is left out and never
  // refuses the document, as any member this version does not know.
  expect(
    accountOf({ buddy: { origin: buddy, otherNetwork: true } }).buddy,
  ).toEqual({ origin: buddy, otherNetwork: true });
  for (const otherNetwork of [false, null, "true", 1, {}])
    expect(
      accountOf({ buddy: { origin: buddy, otherNetwork, unknown: 1 } }).buddy,
    ).toStrictEqual({ origin: buddy });
  expect(Object.hasOwn(accountOf(), "buddy")).toBe(false);
  expect(Object.hasOwn(accountOf({ buddy: null }), "buddy")).toBe(false);
  for (const value of [
    // Not listed, or not personal (a Team Environment's base is two labels
    // and is no Buddy's anyway).
    { origin: "https://buddy.bob.lazurio.io" },
    { origin: "https://buddy.vm-01.example.lazurio.io" },
    { origin: "https://launchpad.ada.lazurio.io" },
    { origin: `${buddy}/` },
    {},
    buddy,
    [],
  ])
    expect({
      value,
      parsed: parseShellAccount(accountDocument({ buddy: value })),
    }).toEqual({ value, parsed: null });
});

test("merged: on the Osobní Prostředí its own document's, else the account's for it; elsewhere only the account's; never on your computer", () => {
  const account = accountOf({ buddy: { origin: buddy } });
  // On the Osobní Prostředí.
  const own = shellOf("personal", { buddy: { origin: buddy } });
  expect(mergeAccount(own, null).buddy).toEqual({ origin: buddy });
  expect(mergeAccount(own, accountOf()).buddy).toEqual({ origin: buddy });
  expect(mergeAccount(shellOf("personal"), account).buddy).toEqual({
    origin: buddy,
  });
  expect(mergeAccount(shellOf("personal"), null).buddy).toBeUndefined();
  // A work or Team Environment: the account decides (the same tailnet).
  expect(mergeAccount(shellOf("work"), account).buddy).toEqual({
    origin: buddy,
  });
  expect(mergeAccount(shellOf("team"), account).buddy).toEqual({
    origin: buddy,
  });
  expect(mergeAccount(shellOf("automated"), account).buddy).toEqual({
    origin: buddy,
  });
  // With the account's word that he is in another network.
  expect(
    mergeAccount(
      shellOf("work"),
      accountOf({ buddy: { origin: buddy, otherNetwork: true } }),
    ).buddy,
  ).toEqual({ origin: buddy, otherNetwork: true });
  expect(mergeAccount(shellOf("work"), accountOf()).buddy).toBeUndefined();
  expect(mergeAccount(shellOf("work"), null).buddy).toBeUndefined();
  // Your computer and a page that is no Environment's (the Dashboard) never.
  expect(mergeAccount(shellOf("workstation"), account).buddy).toBeUndefined();
  const dashboard = parseShell({ ...documentOf("work"), current: null });
  if (dashboard === null) throw new Error("The fixture is a valid document");
  expect(mergeAccount(dashboard, account).buddy).toBeUndefined();
  // A document of another Environment that names one by mistake (or a host
  // that hands over an unparsed one) is never taken.
  const forged = { ...shellOf("work"), buddy: { origin: buddy } } as Shell;
  expect(mergedBuddy(forged, null)).toBeUndefined();
  expect(mergeAccount(forged, accountOf()).buddy).toBeUndefined();
  const elsewhere = {
    ...shellOf("personal"),
    buddy: { origin: "https://buddy.bob.lazurio.io" },
  } as Shell;
  expect(mergedBuddy(elsewhere, null)).toBeUndefined();
  // Without anything to change, the document is the one given.
  const plain = shellOf("work");
  expect(mergeAccount(plain, null)).toBe(plain);
  expect(mergeAccount(own, null)).toBe(own);
});

// F60's addendum of 2026-10-22: Buddy's chat is a T3 Code of his own on his
// origin, which loads the shell like every app of an Environment. On that
// page the rail and the bubble draw nothing (src/shell/elements.ts); every
// other page keeps them as F60 draws them.
test("Buddy's own page: the origin the merged document names as his, known before any document; no app's page, no other Environment's", () => {
  expect(isBuddysOwnPage(buddy)).toBe(true);
  // Every origin a merged document may name as Buddy's is his own page.
  const account = accountOf({ buddy: { origin: buddy } });
  for (const merged of [
    mergeAccount(shellOf("personal", { buddy: { origin: buddy } }), null),
    mergeAccount(shellOf("personal"), account),
    mergeAccount(shellOf("work"), account),
    mergeAccount(shellOf("team"), account),
  ]) {
    const origin = merged.buddy?.origin;
    expect(origin !== undefined && isBuddysOwnPage(origin)).toBe(true);
  }
  for (const page of [
    // The apps that frame him keep their rail and their bubble.
    "https://launchpad.ada.lazurio.io",
    "https://t3code.ada.lazurio.io",
    "https://mausbot.ada.lazurio.io",
    "https://launchpad.vm-01.example.lazurio.io",
    // An Environment's base, an Organization's VM, the Dashboard, your
    // computer, and what only looks like Buddy's origin.
    "https://ada.lazurio.io",
    "https://buddy.vm-01.example.lazurio.io",
    "https://dashboard.lazurio.ai",
    "http://localhost:3773",
    "http://buddy.ada.lazurio.io",
    "https://buddy.ada.lazurio.io:8443",
    "https://buddy.ada.lazurio.io.evil.example",
    "null",
  ])
    expect({ page, own: isBuddysOwnPage(page) }).toEqual({ page, own: false });
});

// ---- The hosted entry and the Launchpad's document ------------------------

const personalEntry = bindings.personalEntry as MachineBinding & {
  entry: NonNullable<MachineBinding["entry"]>;
};
const withBuddy = (binding: MachineBinding, origin: string): unknown =>
  JSON.parse(
    JSON.stringify({
      ...binding,
      entry: { ...binding.entry, buddyOrigin: origin },
    }),
  );

test("the binding records Buddy's origin only on a personal Machine, of its own base host", () => {
  const recorded = parseMachineBinding(
    withBuddy(personalEntry, "https://buddy.example.lazurio.io"),
  );
  expect(recorded?.entry?.buddyOrigin).toBe("https://buddy.example.lazurio.io");
  // Without it the binding is what it was, byte for byte.
  expect(
    JSON.stringify(
      parseMachineBinding(JSON.parse(JSON.stringify(personalEntry))),
    ),
  ).toBe(JSON.stringify(personalEntry));
  for (const origin of [
    "https://buddy.other.lazurio.io",
    "https://launchpad.example.lazurio.io",
    "https://buddy.example.lazurio.io/",
    "http://buddy.example.lazurio.io",
  ])
    expect(() =>
      parseMachineEntry({ ...personalEntry.entry, buddyOrigin: origin }),
    ).toThrow("Invalid hosted entry Buddy origin");
  const work = bindings.organizationEntry;
  expect(() =>
    parseMachineBinding(
      withBuddy(work, "https://buddy.workspace.example.lazurio.io"),
    ),
  ).toThrow();
});

// The handover's `entry.buddy` (plan LZD-0033): a personal VM that declares
// Buddy carries his folder, his profile and his window's origin, and the
// binding records them.
test("the handover's entry.buddy projects Buddy's origin into the binding, and its Launchpad names him", () => {
  const document = { ...personal, entry: withHandoverBuddy(entries.personal) };
  const context = parseMachineContext(Buffer.from(JSON.stringify(document)));
  expect(context.entry?.buddy).toEqual({
    generation: 4,
    folder: "/home/operator/Buddy",
    profile: "buddy",
    external_origin: "https://buddy.example.lazurio.io",
  });
  const recorded = binding(document);
  expect(recorded.entry?.buddyOrigin).toBe("https://buddy.example.lazurio.io");
  expect(recorded).toEqual(personalWithEntry(20000, false, false, true));
  // It reads back as the Folder records it, and the Launchpad names him.
  expect(parseMachineBinding(JSON.parse(JSON.stringify(recorded)))).toEqual(
    recorded,
  );
  expect(
    shellDocument({
      preset: "hosted-personal",
      machine: recorded,
      locale: "cs",
      catalog: { kind: "catalog", organizations: [] },
      buddyOpen: true,
    }).buddy,
  ).toEqual({ origin: "https://buddy.example.lazurio.io" });
  // A handover without it projects exactly as before.
  expect(binding({ ...personal, entry: entries.personal })).toEqual(
    bindings.personalEntry,
  );
});

test("entry.buddy is refused on an Organization's VM, beside another Machine's base host and in any shape the schema does not take", () => {
  const refused = (document: unknown) => {
    const bytes = Buffer.from(JSON.stringify(document));
    expect(() =>
      machineBinding(parseMachineContext(bytes), "a".repeat(64)),
    ).toThrow("machine-context-invalid");
  };
  // The work branch of the schema forbids the member.
  refused({
    ...organization,
    entry: withHandoverBuddy(
      entries.organization,
      "workspace.example.lazurio.io",
    ),
  });
  // Another person's Buddy on this Machine: the schema takes the shape, the
  // binding refuses another base host than its Launchpad's.
  refused({
    ...personal,
    entry: withHandoverBuddy(entries.personal, "other.lazurio.io"),
  });
  const buddyOf = (buddy: unknown) => ({
    ...personal,
    entry: { ...entries.personal, buddy },
  });
  for (const buddy of [
    { external_origin: "http://buddy.example.lazurio.io", listen_port: 3774 },
    { external_origin: "https://buddy.example.lazurio.io/", listen_port: 3774 },
    {
      external_origin: "https://chat.example.lazurio.io",
      listen_port: 3774,
    },
    { external_origin: "https://buddy.example.lazurio.io", listen_port: 80 },
    { external_origin: "https://buddy.example.lazurio.io" },
    {
      external_origin: "https://buddy.example.lazurio.io",
      listen_port: 3774,
      adapter_port: 4105,
    },
    null,
  ])
    refused(buddyOf(buddy));
});

test("the Launchpad of an Osobní Prostředí names Buddy where its entry routes him and he is open; nowhere else", () => {
  const catalog = { kind: "catalog", organizations: [] } as const;
  const originOnly = parseMachineBinding(
    withBuddy(personalEntry, "https://buddy.example.lazurio.io"),
  );
  const recorded = binding({
    ...personal,
    entry: withHandoverBuddy(entries.personal),
  });
  const own = shellDocument({
    preset: "hosted-personal",
    machine: recorded,
    locale: "cs",
    catalog,
    buddyOpen: true,
  });
  expect(own.current).toBe("example");
  expect(own.buddy).toEqual({ origin: "https://buddy.example.lazurio.io" });
  // The same parser as every consumer's takes it.
  expect(parseShell(JSON.parse(JSON.stringify(own)))?.buddy).toEqual(own.buddy);
  for (const [preset, machine] of [
    ["hosted-personal", bindings.personalEntry],
    // An origin recorded without his folder names no Buddy.
    ["hosted-personal", originOnly],
    ["hosted-organization-personal", bindings.organizationEntry],
    ["local", null],
  ] as const)
    expect(
      Object.hasOwn(
        shellDocument({
          preset,
          machine,
          locale: "cs",
          catalog,
          buddyOpen: true,
        }),
        "buddy",
      ),
    ).toBe(false);
  // While Buddy is not open, or the caller does not say he is, his entry
  // alone names no bubble (F60's addendum of 2026-11-09).
  for (const buddyOpen of [false, undefined])
    expect(
      Object.hasOwn(
        shellDocument({
          preset: "hosted-personal",
          machine: recorded,
          locale: "cs",
          catalog,
          ...(buddyOpen === undefined ? {} : { buddyOpen }),
        }),
        "buddy",
      ),
    ).toBe(false);
});

// ---- The context ------------------------------------------------------------

const factsOf = (
  shell: Shell,
  extra: Partial<BuddyContextFacts> = {},
): BuddyContextFacts => ({
  shell,
  space: null,
  active: "apps",
  lang: null,
  path: "/files",
  theme: "light",
  guide: null,
  ...extra,
});

test("the context of a work Environment's page: the facts of the page, in the picker's words", () => {
  const merged = mergeAccount(
    shellOf("work"),
    accountOf({ buddy: { origin: buddy } }),
  );
  expect(buddyContext(factsOf(merged))).toEqual({
    type: "lazurio.buddy.context",
    v: 1,
    lang: "cs",
    theme: "light",
    // The account's name is in English, the document in Czech: the kind's
    // word, as the picker shows it.
    environment: { id: "vm-03.example", kind: "work", name: "Pracovní" },
    organization: { slug: "example", name: "Example Works" },
    app: "apps",
    page: { path: "/files" },
    guide: null,
  });
  const english = mergeAccount(
    shellOf("work", { locale: "en" }),
    accountOf({ buddy: { origin: buddy } }),
  );
  expect(
    buddyContext(
      factsOf(english, {
        active: "chat",
        path: "/0f7e2c1a",
        theme: "dark",
        guide: { explainer: "files", step: 2 },
      }),
    ),
  ).toEqual({
    type: "lazurio.buddy.context",
    v: 1,
    lang: "en",
    theme: "dark",
    environment: { id: "vm-03.example", kind: "work", name: "Work" },
    organization: { slug: "example", name: "Example Works" },
    app: "chat",
    page: { path: "/0f7e2c1a" },
    guide: { explainer: "files", step: 2 },
  });
});

// Plan B2 of #1554: on an Organization's Application the page names no
// Environment, only its own Organization as the person's document names it.
test("the context of an Application's page: no Environment, its Organization, the path", () => {
  const dashboard = parseShell({ ...documentOf("work"), current: null });
  if (dashboard === null) throw new Error("The fixture is a valid document");
  const application = { application: "deals", organization: "example" };
  expect(
    buddyContext(
      factsOf(dashboard, { application, active: null, path: "/deals/7" }),
    ),
  ).toEqual({
    type: "lazurio.buddy.context",
    v: 1,
    lang: "cs",
    theme: "light",
    environment: null,
    organization: { slug: "example", name: "Example Works" },
    app: null,
    page: { path: "/deals/7" },
    guide: null,
  });
  // An Organization the document does not name, and the page with no
  // document at all (an Application's host serves none): by its slug, in the
  // viewer's language, else Czech.
  expect(
    buddyContext(
      factsOf(dashboard, {
        application: { application: "deals", organization: "other" },
      }),
    )?.organization,
  ).toEqual({ slug: "other", name: "other" });
  const bare = buddyContext({
    ...factsOf(dashboard, { application, active: null }),
    shell: null,
    locale: "en",
  });
  expect(bare).toMatchObject({
    lang: "en",
    environment: null,
    organization: { slug: "example", name: "example" },
  });
  expect(
    buddyContext({ ...factsOf(dashboard, { application }), shell: null })?.lang,
  ).toBe("cs");
  // Without an Application and without a document: nothing.
  expect(buddyContext({ ...factsOf(dashboard), shell: null })).toBeNull();
  // The frame takes exactly this context from that Application's page.
  const context = buddyContext(factsOf(dashboard, { application }));
  expect(
    acceptBuddyContext(
      {
        data: context,
        origin: "https://deals.example.lazurio.app",
        fromParent: true,
      },
      "https://deals.example.lazurio.app",
    ),
  ).toEqual(context);
});

// Review of #1568: on an Application's page the shell has no document, and
// the verified viewer arrives only after the redraw that tells the elements'
// listeners; the frame's listeners hear it, so the bubble follows those too.
test("an Application's page without a document: the viewer with Buddy is verified by the time the frame's listeners hear it, and the bubble follows them", async () => {
  const state = createShellState({
    source: () => "origin",
    read: async () => accountDocument({ buddy: { origin: buddy } }),
    report: () => undefined,
    store: null,
    log: () => undefined,
  });
  const seenByListen: (string | null)[] = [];
  const seenByFrame: (string | null)[] = [];
  state.listen(() => seenByListen.push(state.viewer()?.buddy?.origin ?? null));
  state.listenFrame(() =>
    seenByFrame.push(state.viewer()?.buddy?.origin ?? null),
  );
  state.requestAccount();
  state.documentUnavailable();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state.drawn()).toBeNull();
  expect(seenByFrame.at(-1)).toBe(buddy);
  // The general listeners do not see the viewer yet, so the bubble must
  // follow the frame's listeners as well.
  expect(seenByListen.includes(buddy)).toBe(false);
  const elements = await readFile("src/shell/elements.ts", "utf8");
  expect(elements).toContain(`this.unframe ??= state.listenFrame(() => {
      this.drawFrame();
      this.follow();
    });`);
});

test("the context: the kinds of root decision 0207, the element's language, and nothing on your computer or the Dashboard", () => {
  const personal = buddyContext(
    factsOf(shellOf("personal"), { active: "automate", lang: "en" }),
  );
  expect(personal?.environment).toEqual({
    id: "ada",
    kind: "personal",
    name: "Personal",
  });
  expect(personal?.organization).toBeNull();
  expect(personal?.lang).toBe("en");
  expect(buddyContext(factsOf(shellOf("team")))?.environment).toEqual({
    id: "vm-03.example",
    kind: "team",
    name: "Sales",
  });
  // An automated Environment is a work one.
  expect(buddyContext(factsOf(shellOf("automated")))?.environment?.kind).toBe(
    "work",
  );
  expect(buddyContext(factsOf(shellOf("workstation")))).toBeNull();
  const dashboard = parseShell({ ...documentOf("work"), current: null });
  if (dashboard === null) throw new Error("The fixture is a valid document");
  expect(buddyContext(factsOf(dashboard))).toBeNull();
  // Settings, and a page without a column head.
  expect(
    buddyContext(factsOf(shellOf("work"), { active: "settings" }))?.app,
  ).toBe("settings");
  expect(
    buddyContext(factsOf(shellOf("work"), { active: null }))?.app,
  ).toBeNull();
  expect(
    buddyContext(factsOf(shellOf("work"), { active: "module" }))?.app,
  ).toBeNull();
});

test("the context never says a query, a fragment or anything that is no page path", () => {
  for (const path of [
    "/files?token=secret",
    "/x#wsTicket=secret",
    "//evil.example/",
    "files",
    `/${"p".repeat(600)}`,
    "/a b",
  ])
    expect({
      path,
      sent: buddyContext(factsOf(shellOf("work"), { path }))?.page,
    }).toEqual({ path, sent: { path: "/" } });
  // A guide step out of the protocol's bounds is no context at all.
  expect(
    buddyContext(
      factsOf(shellOf("work"), { guide: { explainer: "files", step: 0 } }),
    ),
  ).toBeNull();
});

test("parseBuddyContext refuses an object of another prototype and members it does not know", () => {
  const good = buddyContext(factsOf(shellOf("work"))) as BuddyContext;
  expect(parseBuddyContext({ ...good })).toEqual(good);
  expect(
    parseBuddyContext(Object.assign(Object.create(null), good)),
  ).toBeNull();
  class Context {
    constructor() {
      Object.assign(this, good);
    }
  }
  expect(parseBuddyContext(new Context())).toBeNull();
  expect(
    parseBuddyContext({ ...good, [Symbol("extra")]: true } as unknown),
  ).toBeNull();
  const withGetter = { ...good };
  Object.defineProperty(withGetter, "lang", {
    get: () => "cs",
    enumerable: true,
  });
  expect(parseBuddyContext(withGetter)).toBeNull();
});

// ---- The sends ---------------------------------------------------------------

type Posted = { message: unknown; target: string };
const windowOf = (posted: Posted[]): BuddyFrameWindow => ({
  postMessage(message, target) {
    posted.push({ message, target });
  },
});

test("the context goes after ready, then only when it changed, only to the frame on exactly Buddy's origin", () => {
  const posted: Posted[] = [];
  let frame: BuddyFrameWindow | null = null;
  let path = "/files";
  const sender = createBuddyContextSender({
    origin: buddy,
    frame: () => frame,
    context: () => buddyContext(factsOf(shellOf("work"), { path })),
  });
  // Nothing before ready, nor without a frame.
  expect(sender.changed()).toBe(false);
  expect(sender.ready()).toBe(false);
  frame = windowOf(posted);
  sender.reset();
  expect(sender.changed()).toBe(false);
  expect(sender.ready()).toBe(true);
  expect(sender.changed()).toBe(false);
  path = "/settings/general";
  expect(sender.changed()).toBe(true);
  expect(sender.changed()).toBe(false);
  // A frame loaded anew hears it again.
  expect(sender.ready()).toBe(true);
  expect(posted.map(({ target }) => target)).toEqual([buddy, buddy, buddy]);
  expect(
    posted.map(({ message }) => (message as BuddyContext).page.path),
  ).toEqual(["/files", "/settings/general", "/settings/general"]);
  // Never to an origin that is no Buddy's, never `*`.
  const none: Posted[] = [];
  const star = createBuddyContextSender({
    origin: "*",
    frame: () => windowOf(none),
    context: () => buddyContext(factsOf(shellOf("work"))),
  });
  expect(star.ready()).toBe(false);
  expect(none).toEqual([]);
});

// ---- The bubble over a faked page ---------------------------------------

function memory(): Store & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

/** The bubble over a faked page: the document it reads, what it draws,
 * where the focus goes, what it posts, and the guide it asks. */
function fakeBubble(
  options: Readonly<{
    origin?: string | null;
    session?: Store;
    known?: readonly string[];
    tour?: boolean;
    plays?: boolean;
    probe?: (probe: number) => void;
  }> = {},
) {
  const log = {
    drawn: [] as (BuddyBubbleModel | null)[],
    focus: [] as string[],
    posted: [] as Posted[],
    played: [] as string[],
    // What the page hears of his window, and where the focus was by then.
    opened: [] as Readonly<{ open: boolean; focus: string | undefined }>[],
  };
  const page = {
    hidden: false,
    origin: options.origin === undefined ? buddy : options.origin,
    shell: mergeAccount(
      shellOf("work"),
      accountOf({ buddy: { origin: buddy } }),
    ),
    active: "chat" as string | null,
    path: "/files",
    playing: null as string | null,
    meeting: null as BuddyMeeting | null,
    signal: null as ShellBuddySignal | null,
    viewing: true,
    // What his picture tells once the view draws it for an origin, as the
    // view's load or failure does: true (loaded), false, or null (not yet).
    reaches: true as boolean | null,
    otherNetwork: false,
  };
  // The waits for his frame's `ready`; the test runs them out.
  const waits = new Set<() => void>();
  let toldFor: string | null = null;
  const frame = windowOf(log.posted);
  const session = options.session ?? memory();
  const bubble = createBuddyBubble({
    ...(options.probe === undefined ? {} : { probe: options.probe }),
    origin: () => page.origin,
    otherNetwork: () => page.otherNetwork,
    later: (run, ms) => {
      expect(ms).toBe(buddyReadyMs);
      waits.add(run);
      return () => waits.delete(run);
    },
    facts: () => ({
      shell: page.shell,
      space: null,
      active: page.active,
      lang: null,
      path: page.path,
      theme: "light",
    }),
    meeting: () => page.meeting,
    signal: () => page.signal,
    frameWindow: () => (log.drawn.at(-1)?.frame ? frame : null),
    session,
    draw: (model) => {
      log.drawn.push(model);
      if (model === null) toldFor = null;
      else if (model.origin !== toldFor && page.reaches !== null) {
        toldFor = model.origin;
        bubble.reachability(page.reaches);
      }
    },
    focus: (target) => {
      log.focus.push(target);
    },
    viewing: () => page.viewing,
    hidden: () => page.hidden,
    opened: (open) => {
      log.opened.push({ open, focus: log.focus.at(-1) });
    },
    guide: {
      known: () => options.known ?? principleIds,
      playing: () => page.playing,
      tour: () => options.tour ?? false,
      kind: () => "work",
      play: (explainer) => {
        log.played.push(explainer);
        if (options.plays === false) return false;
        page.playing = explainer;
        return true;
      },
    },
  });
  const last = () => log.drawn.at(-1) ?? null;
  const fromFrame = (data: unknown, origin = buddy) =>
    bubble.receive({ data, origin, source: frame });
  const contexts = () =>
    log.posted
      .map(({ message }) => message as { type: string })
      .filter((message) => message.type === "lazurio.buddy.context");
  const waitedOut = () => {
    for (const run of [...waits]) {
      waits.delete(run);
      run();
    }
  };
  return {
    bubble,
    log,
    page,
    frame,
    session,
    last,
    fromFrame,
    contexts,
    waits,
    waitedOut,
  };
}

test("the frame hears whether his window shows it: after its ready, on every open and close, never the same twice, and it stays alive (F60 point 3)", () => {
  const { bubble, last, fromFrame, log, page } = fakeBubble();
  const shown = () =>
    log.posted
      .map(({ message, target }) => ({
        message: message as { type: string; v?: number; shown?: boolean },
        target,
      }))
      .filter(({ message }) => message.type === "lazurio.buddy.shown")
      .map(({ message, target }) => {
        expect<unknown>(message).toEqual({
          type: "lazurio.buddy.shown",
          v: 1,
          shown: message.shown,
        });
        expect(target).toBe(buddy);
        return message.shown;
      });
  bubble.update();
  bubble.toggle();
  const frame = last()?.frame;
  // Nothing before the frame says it is ready.
  expect(shown()).toEqual([]);
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(shown()).toEqual([true]);
  // `shown` and the size go before the context: a frame takes a context
  // without `shown` for an older host's.
  expect(
    log.posted
      .map(({ message }) => (message as { type: string }).type)
      .filter((type) => type.startsWith("lazurio.buddy.")),
  ).toEqual([
    "lazurio.buddy.shown",
    "lazurio.buddy.layout",
    "lazurio.buddy.context",
  ]);
  // The person closes the window on the same page: the frame stays and
  // hears it, so an answer that comes now stays unread.
  bubble.toggle();
  expect(last()).toMatchObject({ layout: "closed", frame });
  expect(shown()).toEqual([true, false]);
  bubble.changed();
  expect(shown()).toEqual([true, false]);
  // Opened again: shown, without loading anew.
  bubble.toggle();
  expect(last()?.frame).toBe(frame);
  expect(shown()).toEqual([true, false, true]);
  // The window steps aside for an explanation the frame asked for, and
  // returns.
  fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  bubble.guided({ type: "started", explainer: "files" });
  page.playing = null;
  bubble.guided({ type: "done", explainer: "files" });
  expect(shown()).toEqual([true, false, true, false, true]);
  // A frame loaded anew (a sign-in) hears it again.
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(shown()).toEqual([true, false, true, false, true, true]); // Never to an origin that is no Buddy's, never `*`.
  const none: Posted[] = [];
  const star = protocol.createBuddyShownSender({
    origin: "*",
    frame: () => windowOf(none),
    shown: () => true,
  });
  expect(star.ready()).toBe(false);
  expect(none).toEqual([]);
});

test("the frame hears it is shown only while the person looks at the page: blur, another tab and focus coming back (#1151)", () => {
  const { bubble, fromFrame, log, page } = fakeBubble();
  const shown = () =>
    log.posted
      .map(({ message }) => message as { type: string; shown?: boolean })
      .filter((message) => message.type === "lazurio.buddy.shown")
      .map((message) => message.shown);
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(shown()).toEqual([true]);
  // The person moves to another window: the open window shows nothing.
  page.viewing = false;
  bubble.viewingChanged();
  expect(shown()).toEqual([true, false]);
  // Said again without a change: nothing new.
  bubble.viewingChanged();
  expect(shown()).toEqual([true, false]);
  // Back, or into Buddy's frame (the page still has the focus): shown.
  page.viewing = true;
  bubble.viewingChanged();
  expect(shown()).toEqual([true, false, true]);
  // Closed while the person looks: not shown, and looking away adds nothing.
  bubble.toggle();
  page.viewing = false;
  bubble.viewingChanged();
  expect(shown()).toEqual([true, false, true, false]);
});

test("a frame hidden behind his hello hears it is not shown: the frame exists, the meeting returns, the hello opens, the meeting ends", () => {
  const { bubble, last, fromFrame, log, page } = fakeBubble();
  const shown = () =>
    log.posted
      .map(({ message }) => message as { type: string; shown?: boolean })
      .filter((message) => message.type === "lazurio.buddy.shown")
      .map((message) => message.shown);
  bubble.update();
  bubble.toggle();
  const frame = last()?.frame;
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(shown()).toEqual([true]);
  // The meeting returns: the open window closes.
  page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
  bubble.update();
  expect(last()).toMatchObject({ layout: "closed", frame });
  expect(shown()).toEqual([true, false]);
  // The hello opens in the panel; the frame stays hidden behind it, so it
  // hears nothing that would read his answers as seen.
  bubble.toggle();
  expect(last()?.layout).toBe("panel");
  expect(last()?.meeting).not.toBeNull();
  expect(shown()).toEqual([true, false]);
  // The meeting ends: the window closes, and the frame still is not shown.
  page.meeting = null;
  bubble.update();
  expect(last()?.layout).toBe("closed");
  expect(shown()).toEqual([true, false]);
  // Only the next open shows the frame again.
  bubble.toggle();
  expect(last()).toMatchObject({ layout: "panel", meeting: null, frame });
  expect(shown()).toEqual([true, false, true]);
});

test("a frame loaded anew behind his hello hears its ready answered, that it is hidden, and stays hidden until opened", () => {
  const { bubble, last, fromFrame, log, page } = fakeBubble();
  const sent = () =>
    log.posted
      .map(({ message }) => message as { type: string; shown?: boolean })
      // The size has its own test below.
      .filter(
        (message) =>
          message.type.startsWith("lazurio.buddy.") &&
          message.type !== "lazurio.buddy.layout",
      )
      .map((message) =>
        message.type === "lazurio.buddy.shown"
          ? `shown:${message.shown}`
          : message.type,
      );
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(sent()).toEqual(["shown:true", "lazurio.buddy.context"]);
  // The meeting returns: the window closes.
  page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
  bubble.update();
  expect(sent()).toEqual([
    "shown:true",
    "lazurio.buddy.context",
    "shown:false",
  ]);
  // The kept frame loads anew (a sign-in) while the hello is shown: its
  // ready is answered, hidden first, then the context.
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(sent().slice(3)).toEqual(["shown:false", "lazurio.buddy.context"]);
  // It still asks for nothing while the hello is shown.
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(last()?.layout).toBe("panel");
  // The meeting ends with the window closed: nothing more, it stays hidden.
  page.meeting = null;
  bubble.update();
  expect(last()?.layout).toBe("closed");
  expect(sent().slice(3)).toEqual(["shown:false", "lazurio.buddy.context"]);
  // Opened: shown.
  bubble.toggle();
  expect(sent().slice(5)).toEqual(["shown:true"]);
});

test("every context the frame hears comes after its current shown, also to a frame loaded anew before the host saw its ready", () => {
  const { bubble, fromFrame, log, page } = fakeBubble();
  const sent = () =>
    log.posted
      .map(({ message }) => message as { type: string; shown?: boolean })
      // The size has its own test below.
      .filter(
        (message) =>
          message.type.startsWith("lazurio.buddy.") &&
          message.type !== "lazurio.buddy.layout",
      )
      .map((message) =>
        message.type === "lazurio.buddy.shown"
          ? `shown:${message.shown}`
          : message.type,
      );
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  bubble.toggle();
  expect(sent()).toEqual([
    "shown:true",
    "lazurio.buddy.context",
    "shown:false",
  ]);
  // The hidden frame loads anew; before the host handles its new ready,
  // the page changes: the context goes, with shown before it.
  page.path = "/settings/general";
  bubble.changed();
  expect(sent().slice(3)).toEqual(["shown:false", "lazurio.buddy.context"]);
  // Its ready then: shown and the context again, shown once.
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(sent().slice(5)).toEqual(["shown:false", "lazurio.buddy.context"]);
  // A change of the window alone is one shown.
  bubble.toggle();
  expect(sent().slice(7)).toEqual(["shown:true"]);
});

test("the frame hears the size his window shows: after its ready, before every context and on every change, also one the host made by itself (F60's addendum of 2026-11-21)", () => {
  const { bubble, fromFrame, log, page } = fakeBubble();
  const sizes = () =>
    log.posted
      .map(({ message, target }) => ({
        message: message as { type: string; mode?: string },
        target,
      }))
      .filter(({ message }) => message.type === "lazurio.buddy.layout")
      .map(({ message, target }) => {
        expect<unknown>(message).toEqual({
          type: "lazurio.buddy.layout",
          v: 1,
          mode: message.mode,
        });
        expect(target).toBe(buddy);
        return message.mode;
      });
  bubble.update();
  bubble.toggle();
  // Nothing before the frame says it is ready.
  expect(sizes()).toEqual([]);
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(sizes()).toEqual(["panel"]);
  // The frame asks for full screen and hears the size the host took.
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(sizes()).toEqual(["panel", "fullscreen"]);
  // Escape on the page makes the window small by itself: the frame hears it.
  expect(bubble.escape()).toBe(true);
  expect(sizes()).toEqual(["panel", "fullscreen", "panel"]);
  // A change of the page alone repeats the size before its context.
  page.path = "/settings/general";
  bubble.changed();
  expect(sizes()).toEqual(["panel", "fullscreen", "panel", "panel"]);
  // Closed by the person, and opened again.
  bubble.toggle();
  bubble.toggle();
  expect(sizes()).toEqual([
    "panel",
    "fullscreen",
    "panel",
    "panel",
    "closed",
    "panel",
  ]);
  // Never to an origin that is no Buddy's, never `*`.
  const none: Posted[] = [];
  const star = protocol.createBuddyLayoutSender({
    origin: "*",
    frame: () => windowOf(none),
    layout: () => "fullscreen",
  });
  expect(star.ready()).toBe(false);
  expect(none).toEqual([]);
});

test("without Buddy's origin the bubble draws nothing, makes no frame and hears nothing", () => {
  const { bubble, log, fromFrame } = fakeBubble({ origin: null });
  bubble.update();
  bubble.toggle();
  expect(bubble.escape()).toBe(false);
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  bubble.changed();
  expect(log.drawn.every((model) => model === null)).toBe(true);
  expect(log.posted).toEqual([]);
  expect(log.focus).toEqual([]);
});

test("with Buddy's origin: the launcher with his picture, no frame before the first click, then exactly the frame's attributes", () => {
  const { bubble, last, log } = fakeBubble();
  bubble.update();
  expect(last()).toEqual({
    origin: buddy,
    shown: true,
    outOfReach: null,
    launcher: {
      avatar: `${buddy}/assets/avatar.webp`,
      label: "Buddy",
      expanded: false,
      away: false,
      outOfReach: null,
      badge: null,
      sign: null,
      spot: false,
    },
    frame: null,
    meeting: null,
    layout: "closed",
  });
  bubble.toggle();
  expect(last()?.frame).toEqual({
    src: `${buddy}/`,
    title: "Buddy",
    sandbox:
      "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
    referrerpolicy: "origin",
    allow: "clipboard-write",
  });
  expect(last()?.frame).toMatchObject(buddyFrameAttributes);
  expect(last()?.layout).toBe("panel");
  expect(last()?.launcher.expanded).toBe(true);
  expect(log.focus).toEqual(["frame"]);
  // Closed, the frame stays: opened again, the conversation is as it was.
  const frame = last()?.frame;
  bubble.toggle();
  expect(last()?.layout).toBe("closed");
  expect(last()?.frame).toBe(frame ?? null);
  expect(log.focus).toEqual(["frame", "launcher"]);
});

test("full screen: the frame asks for it, Escape returns to the panel, the choice kept for the tab", () => {
  const session = memory();
  const { bubble, last, fromFrame, log } = fakeBubble({ session });
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(last()?.layout).toBe("fullscreen");
  expect(session.items.get(buddyLayoutKey)).toBe("fullscreen");
  // Closed and opened again: full screen, as chosen.
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "closed" });
  expect(last()?.layout).toBe("closed");
  expect(log.focus.at(-1)).toBe("launcher");
  bubble.toggle();
  expect(last()?.layout).toBe("fullscreen");
  // A page of the same tab opens in it too.
  const next = fakeBubble({ session });
  next.bubble.update();
  next.bubble.toggle();
  expect(next.last()?.layout).toBe("fullscreen");
  // Escape: back to the panel, and that is the choice now; then closed.
  expect(bubble.escape()).toBe(true);
  expect(last()?.layout).toBe("panel");
  expect(session.items.get(buddyLayoutKey)).toBe("panel");
  expect(bubble.escape()).toBe(true);
  expect(last()?.layout).toBe("closed");
  expect(bubble.escape()).toBe(false);
});

test("the frame resizes or closes a window the person opened; it never opens one, and a refused message changes nothing", () => {
  const { bubble, last, fromFrame, log, frame } = fakeBubble();
  bubble.update();
  // Before the first click there is no frame to hear.
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "panel" });
  expect(last()?.layout).toBe("closed");
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "closed" });
  expect(last()?.layout).toBe("closed");
  const drawn = log.drawn.length;
  // Closed: no request opens it.
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "panel" });
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(log.drawn.length).toBe(drawn);
  bubble.toggle();
  for (const refused of [
    // Another origin, another window, another shape.
    () =>
      fromFrame(
        { type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" },
        "https://buddy.bob.lazurio.io",
      ),
    () =>
      bubble.receive({
        data: { type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" },
        origin: buddy,
        source: windowOf([]),
      }),
    () => fromFrame({ type: "lazurio.buddy.layout", v: 2, mode: "fullscreen" }),
    () =>
      fromFrame({
        type: "lazurio.buddy.layout",
        v: 1,
        mode: "fullscreen",
        width: 2000,
      }),
  ]) {
    refused();
    expect(last()?.layout).toBe("panel");
  }
  expect(frame).toBeDefined();
});

test("ready brings the context; it follows the page's changes without repeating itself", () => {
  const { bubble, page, fromFrame, contexts } = fakeBubble();
  bubble.update();
  bubble.toggle();
  // Nothing before the frame says it is ready.
  bubble.changed();
  expect(contexts()).toEqual([]);
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(contexts()).toEqual([
    expect.objectContaining({ app: "chat", page: { path: "/files" } }),
  ]);
  bubble.changed();
  bubble.update();
  expect(contexts().length).toBe(1);
  page.path = "/settings/general";
  page.active = "settings";
  bubble.changed();
  expect(contexts().at(-1)).toEqual(
    expect.objectContaining({
      app: "settings",
      page: { path: "/settings/general" },
    }),
  );
  // The frame loaded again (a sign-in): it hears the context anew.
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(contexts().length).toBe(3);
});

test("the guide's last step is in the context until the page's path changes", () => {
  const { bubble, page, fromFrame, contexts } = fakeBubble();
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  bubble.guideShown("files", 0);
  expect(contexts().at(-1)).toEqual(
    expect.objectContaining({ guide: { explainer: "files", step: 1 } }),
  );
  bubble.guideShown("files", 2);
  expect(contexts().at(-1)).toEqual(
    expect.objectContaining({ guide: { explainer: "files", step: 3 } }),
  );
  page.path = "/integrations";
  bubble.changed();
  expect(contexts().at(-1)).toEqual(
    expect.objectContaining({ guide: null, page: { path: "/integrations" } }),
  );
});

test("the frame asks for an explanation: the window steps aside while it plays, the frame hears started and done, the window returns", () => {
  const { bubble, last, fromFrame, log, page } = fakeBubble();
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  expect(log.played).toEqual(["files"]);
  expect(last()?.layout).toBe("closed");
  const started: GuideEvent = { type: "started", explainer: "files" };
  bubble.guided(started);
  page.playing = null;
  bubble.guided({ type: "done", explainer: "files" });
  expect(last()?.layout).toBe("panel");
  expect(log.focus.at(-1)).toBe("frame");
  const replies = log.posted
    .map(({ message, target }) => ({ message, target }))
    .filter(({ message }) =>
      (message as { type: string }).type.startsWith("lazurio.guide."),
    );
  expect(replies).toEqual([
    {
      message: {
        type: "lazurio.guide.started",
        v: 1,
        explainer: "files",
        kind: "work",
      },
      target: buddy,
    },
    {
      message: {
        type: "lazurio.guide.done",
        v: 1,
        explainer: "files",
        kind: "work",
      },
      target: buddy,
    },
  ]);
  // A "?" of the page is not the frame's: it hears nothing of it.
  const before = log.posted.length;
  bubble.guided({ type: "started", explainer: "vault" });
  bubble.guided({ type: "closed", explainer: "vault" });
  expect(log.posted.length).toBe(before);
});

test("an explanation asked while another plays or Začínáme comes first answers busy; a hidden frame asks nothing", () => {
  const busy = fakeBubble({ tour: true });
  busy.bubble.update();
  busy.bubble.toggle();
  busy.fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  expect(busy.log.played).toEqual([]);
  expect(busy.last()?.layout).toBe("panel");
  expect(busy.log.posted.map(({ message }) => message)).toEqual([
    { type: "lazurio.guide.busy", v: 1, explainer: "files", kind: "work" },
  ]);
  const hidden = fakeBubble();
  hidden.bubble.update();
  hidden.bubble.toggle();
  hidden.bubble.toggle();
  hidden.fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  expect(hidden.log.played).toEqual([]);
  expect(hidden.log.posted).toEqual([]);
  // An explanation that does not play brings the window straight back.
  const none = fakeBubble({ plays: false });
  none.bubble.update();
  none.bubble.toggle();
  none.fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  expect(none.last()?.layout).toBe("panel");
});

test("the person takes over while an explanation plays: the frame still hears its end, the window does not return by itself", () => {
  const { bubble, last, fromFrame, log } = fakeBubble();
  bubble.update();
  bubble.toggle();
  fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  bubble.guided({ type: "started", explainer: "files" });
  bubble.toggle();
  expect(last()?.layout).toBe("panel");
  bubble.toggle();
  bubble.guided({ type: "closed", explainer: "files" });
  expect(last()?.layout).toBe("closed");
  expect(
    log.posted.map(({ message }) => (message as { type: string }).type),
  ).toEqual(["lazurio.guide.started", "lazurio.guide.closed"]);
});

test("another origin is another frame; without one the bubble is gone", () => {
  const { bubble, page, last } = fakeBubble();
  bubble.update();
  bubble.toggle();
  expect(last()?.frame?.src).toBe(`${buddy}/`);
  page.origin = "https://buddy.bob.lazurio.io";
  bubble.update();
  expect(last()).toEqual(
    expect.objectContaining({
      origin: "https://buddy.bob.lazurio.io",
      frame: null,
      layout: "closed",
    }),
  );
  page.origin = null;
  bubble.update();
  expect(last()).toBeNull();
});

test("while Buddy is out presenting the guide his launcher waits empty, and shows him again once he is back (F56's addendum (7) of 2026-10-25)", () => {
  const { bubble, page, last, log } = fakeBubble();
  bubble.update();
  expect(last()?.launcher.away).toBe(false);
  bubble.guideOut(true);
  expect(last()?.launcher).toEqual({
    avatar: `${buddy}/assets/avatar.webp`,
    label: "Buddy",
    expanded: false,
    away: true,
    outOfReach: null,
    badge: null,
    sign: null,
    spot: false,
  });
  // Said once; the window, the frame and the focus are as they were.
  const drawn = log.drawn.length;
  bubble.guideOut(true);
  expect(log.drawn.length).toBe(drawn);
  expect(last()?.layout).toBe("closed");
  expect(last()?.frame).toBeNull();
  expect(log.focus).toEqual([]);
  // The launcher still opens his window while he is out.
  bubble.toggle();
  expect(last()?.launcher).toEqual(
    expect.objectContaining({ expanded: true, away: true }),
  );
  bubble.toggle();
  // He is out though the origin changes under him; back, he is there again.
  page.origin = "https://buddy.bob.lazurio.io";
  bubble.update();
  expect(last()?.launcher.away).toBe(true);
  bubble.guideOut(false);
  expect(last()?.launcher.away).toBe(false);
  // Without an origin nothing is drawn, out or not.
  page.origin = null;
  bubble.update();
  bubble.guideOut(true);
  expect(last()).toBeNull();
});

// ---- The guide with Buddy's bubble ----------------------------------------

test("with Buddy's bubble a fork's page knows the principles, listens to no '?' and invites nobody to get a Buddy", () => {
  let shows = false;
  const counts = { listening: 0, following: 0 };
  const drawn: { view: GuideView; actions: GuideActions }[] = [];
  const guide = createGuide({
    shell: () => shellOf("work"),
    copy: shellMessages,
    follow: () => {
      counts.following += 1;
      return () => {
        counts.following -= 1;
      };
    },
    listenHelp: () => {
      counts.listening += 1;
      return () => {
        counts.listening -= 1;
      };
    },
    layer: () => ({
      draw(view, actions) {
        if (view !== null) drawn.push({ view, actions });
      },
      say() {},
    }),
    announce: () => undefined,
    buddy: () =>
      shows ? { picture: `${buddy}/assets/avatar.webp`, name: "Buddy" } : null,
  });
  guide.attach({ getAttribute: () => null });
  expect(guide.known()).toEqual([]);
  expect(guide.play("buddy", null)).toBe(false);
  shows = true;
  guide.changed();
  expect(guide.known()).toEqual(principleIds);
  expect(counts).toEqual({ listening: 0, following: 1 });
  expect(guide.play("buddy", null)).toBe(true);
  expect(guide.attention.playing()).toBe("buddy");
  // At its last step, nobody is asked to get the Buddy who is here.
  drawn.at(-1)?.actions.step(9);
  const end = drawn.at(-1)?.view;
  expect(end?.stop).toBe((end?.explanation.steps.length ?? 0) - 1);
  expect(end?.invite).toBeNull();
  // The tour's wish is readable for the frame's `busy`.
  guide.attention.tour(true);
  expect(guide.attention.tourWants()).toBe(true);
  // The bubble gone: the engine lets go of the page.
  shows = false;
  guide.changed();
  expect(guide.known()).toEqual([]);
  expect(counts).toEqual({ listening: 0, following: 0 });
  expect(guide.attention.playing()).toBeNull();
});

test("where his bubble shows Buddy presents every explanation himself, with his picture from his origin; without it the neutral guide says the same words and steps (F56's addendum (7) of 2026-10-25)", () => {
  /** Every view a page draws while a principle and a host's explanation
   * play step by step, with Buddy's bubble or without it. */
  const play = (shows: boolean) => {
    const drawn: GuideView[] = [];
    let actions: GuideActions | null = null;
    const guide = createGuide({
      shell: () => shellOf("work"),
      copy: shellMessages,
      follow: () => () => undefined,
      listenHelp: () => () => undefined,
      layer: () => ({
        draw(view, given) {
          actions = given;
          if (view !== null) drawn.push(view);
        },
        say() {},
      }),
      announce: () => undefined,
      buddy: () =>
        shows
          ? { picture: `${buddy}/assets/avatar.webp`, name: "Buddy" }
          : null,
    });
    guide.attach({ getAttribute: () => "cs" });
    guide.provide([
      {
        id: "files-team",
        title: "Soubory",
        steps: [
          { text: "Sdílí {toto}", at: "files-list" },
          { text: "Agenti sem ukládají výsledky" },
        ],
      },
    ]);
    for (const id of ["environment", "files-team"]) {
      expect(guide.play(id, null)).toBe(true);
      for (let stop = 1; stop < 5; stop += 1)
        (actions as GuideActions | null)?.step(stop);
      (actions as GuideActions | null)?.done();
    }
    return drawn;
  };
  const withBuddy = play(true);
  const without = play(false);
  expect(withBuddy.length).toBeGreaterThan(4);
  expect(withBuddy.map((view) => view.buddy)).toEqual(
    withBuddy.map(() => ({
      picture: `${buddy}/assets/avatar.webp`,
      name: "Buddy",
    })),
  );
  expect(without.map((view) => view.buddy)).toEqual(without.map(() => null));
  // Only who presents differs: the explanation, its steps, the step shown,
  // the scene and the words are the same.
  const said = (views: readonly GuideView[]) =>
    views.map(({ explanation, stop, scene, words }) => ({
      explanation,
      stop,
      scene,
      words,
    }));
  expect(said(withBuddy)).toEqual(said(without));
});

// ---- The element ------------------------------------------------------------

test("<lazurio-buddy> makes its shadow root only through the guide's layer or the bubble's view, and the view frames with exactly the model's attributes", async () => {
  const elements = await readFile("src/shell/elements.ts", "utf8");
  const view = await readFile("src/shell/buddy-element.ts", "utf8");
  const element = elements.slice(
    elements.indexOf("export class LazurioBuddy"),
    elements.indexOf("/** Whether the nearest ancestor"),
  );
  expect(element).not.toContain("attachShadow");
  expect(element).toContain("createBuddyBubbleView(this");
  // The view is made only for a model to draw.
  expect(element).toMatch(
    /if \(model !== null\)\s+this\.view \?\?= createBuddyBubbleView/,
  );
  for (const attribute of ["sandbox", "referrerpolicy", "allow"])
    expect(view).toContain(
      `made.setAttribute("${attribute}", model.frame.${attribute});`,
    );
  expect(view).toContain("made.src = model.frame.src;");
  expect(view).not.toContain("credentialless");
});

test("the launcher starts in the same corner in every app with Buddy's figure free at 48 x 52 px, and full screen covers the window (F60's addenda of 2026-10-25 and 2026-11-14)", () => {
  // The prototype's corner: 22 px from the right and bottom edges in the
  // Launchpad, Chat and Automate alike, the launcher's box 58 px; his figure
  // stands free in it, no disc, with its pixels kept sharp.
  expect(buddyLauncherSize).toBe(58);
  expect(buddyLauncherOffset).toEqual({ right: 22, bottom: 22 });
  expect(buddyLauncherFigure).toEqual({ width: 48, height: 52 });
  expect(buddyBubbleCss).not.toContain("data-app");
  expect(buddyBubbleCss).toContain(
    ".bubble { --buddy-right: var(--lazurio-buddy-right, 22px); --buddy-bottom: var(--lazurio-buddy-bottom, 22px);",
  );
  expect(buddyBubbleCss).toContain(
    ".launcher img { display: block; width: 48px; height: 52px; object-fit: contain; image-rendering: pixelated; pointer-events: none;",
  );
  expect(buddyBubbleCss).toContain(
    "background: transparent; color: var(--lz-ink); cursor: grab; touch-action: none;",
  );
  // Full screen covers the whole window; the frame keeps its own reading
  // width, and nothing is left around it to dim or click.
  expect(buddyBubbleCss).toContain(
    ".window:modal { inset: 0; width: 100%; height: 100%; margin: 0; border: 0; border-radius: 0; box-shadow: none; }",
  );
  expect(buddyBubbleCss).not.toContain("::backdrop");
  expect(buddyBubbleCss).not.toContain("760px");
});

test("no page keeps room for Buddy: the shell never writes `--lazurio-buddy-clearance`, which stays declared in interface v1 (F60's addendum of 2026-12-09, #1016)", async () => {
  const view = await readFile("src/shell/buddy-element.ts", "utf8");
  const styles = await readFile("src/shell/buddy-styles.ts", "utf8");
  for (const source of [view, styles]) {
    expect(source).not.toContain("setProperty(buddyClearanceProperty");
    expect(source).not.toContain('"--lazurio-buddy-clearance"');
  }
  expect(shellElementInterface.properties).toContain(
    "--lazurio-buddy-clearance",
  );
});

// ---- Before the person met Buddy (F60's addendum of 2026-10-26) -------------
//
// The prototype of prototypes-lazurio #92: on every app of his own Osobní
// Prostředí, until his step needs nothing before the meeting, the launcher
// shows "1" and his window his hello and one action to Začínáme; no frame of
// his chat is made then. The Launchpad opens his window at the meeting's end
// and lifts the launcher over its dialog while the dialog shows his signs.

const meetHref =
  "https://launchpad.ada.lazurio.io/settings/start#lazurio-start=meet-buddy";

test("the shell document says what Buddy's step needs next only beside his missing step; anything else is no document", () => {
  const own = shellOf("personal", {
    buddy: { origin: buddy },
    setup: { buddy: "missing", buddyNext: "introduce", github: "missing" },
  });
  expect(own.setup).toEqual({
    buddy: "missing",
    buddyNext: "introduce",
    github: "missing",
  });
  // Absent: as every document before it.
  const before = shellOf("personal", {
    setup: { buddy: "missing", github: "missing" },
  });
  expect(Object.hasOwn(before.setup ?? {}, "buddyNext")).toBe(false);
  for (const setup of [
    { buddy: "ready", buddyNext: "introduce", github: "missing" },
    { buddy: "unknown", buddyNext: "introduce", github: "missing" },
    { buddyNext: "introduce", github: "missing" },
    // Buddy's own sign-in is gone: no document asks for it.
    { buddy: "missing", buddyNext: "sign-in", github: "missing" },
    { buddy: "missing", buddyNext: "Introduce", github: "missing" },
    { buddy: "missing", buddyNext: null, github: "missing" },
    { buddy: "missing", buddyNext: 1, github: "missing" },
  ])
    expect({
      setup,
      parsed: parseShell(documentOf("personal", { setup })),
    }).toEqual({ setup, parsed: null });
});

test("Buddy's step before the meeting counts only on a page of his own Osobní Prostředí, with Začínáme on the Apps address the document names", () => {
  const ownWith = (setup: Record<string, unknown>) =>
    shellOf("personal", { buddy: { origin: buddy }, setup });
  const meet = ownWith({
    buddy: "missing",
    buddyNext: "introduce",
    github: "missing",
  });
  expect(buddyMeeting(meet, buddy, null)).toEqual({
    step: "introduce",
    href: meetHref,
    lang: "cs",
  });
  expect(buddyMeeting(meet, buddy, "en")?.lang).toBe("en");
  expect(buddyMeeting(meet, buddy, "de")?.lang).toBe("cs");
  // Met, or nothing said: the bubble is as before.
  for (const setup of [
    { buddy: "ready", github: "missing" },
    { buddy: "missing", github: "missing" },
    { buddy: "unknown", github: "connected" },
  ])
    expect(buddyMeeting(ownWith(setup), buddy, null)).toBeNull();
  expect(
    buddyMeeting(
      shellOf("personal", { buddy: { origin: buddy } }),
      buddy,
      null,
    ),
  ).toBeNull();
  // Another Environment's page knows nothing of him: the account's Buddy on
  // a work page, whatever its own document says.
  const work = mergeAccount(
    shellOf("work", {
      setup: { buddy: "missing", buddyNext: "introduce", github: "missing" },
    }),
    accountOf({ buddy: { origin: buddy } }),
  );
  expect(buddyMeeting(work, buddy, null)).toBeNull();
  // Another person's Buddy, or none: nothing.
  expect(buddyMeeting(meet, "https://buddy.bob.lazurio.io", null)).toBeNull();
  expect(buddyMeeting(meet, null, null)).toBeNull();
  expect(buddyMeeting(null, buddy, null)).toBeNull();
  // A document a page drew itself is read by the same rules: his next part
  // only beside his missing step, and Začínáme only at an https Apps
  // address, never a path the page would resolve against another origin.
  const drawn = (setup: object, apps = "https://launchpad.ada.lazurio.io/") =>
    ({
      ...meet,
      setup,
      environments: meet.environments.map((entry) => ({
        ...entry,
        apps: { ...entry.apps, apps },
      })),
    }) as Shell;
  expect(
    buddyMeeting(
      drawn({ buddy: "ready", buddyNext: "introduce", github: "missing" }),
      buddy,
      null,
    ),
  ).toBeNull();
  expect(
    buddyMeeting(
      drawn(
        { buddy: "missing", buddyNext: "introduce", github: "missing" },
        "/",
      ),
      buddy,
      null,
    ),
  ).toBeNull();
});

test("before the meeting: the launcher shows 1 and his window his hello and one action, never the frame; the window closes once the meeting is over", () => {
  const session = memory();
  session.setItem(buddyLayoutKey, "fullscreen");
  const { bubble, page, last, log, fromFrame } = fakeBubble({ session });
  page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
  bubble.update();
  expect(last()?.launcher).toEqual({
    avatar: `${buddy}/assets/avatar.webp`,
    label: "Buddy, 1 nová zpráva",
    expanded: false,
    away: false,
    outOfReach: null,
    badge: "1",
    sign: null,
    spot: false,
  });
  expect(last()?.meeting).toEqual({
    step: "introduce",
    hello: "Ahoj, já jsem váš Buddy.",
    line: "Pojďme se seznámit, ať vím, jak vám mám říkat.",
    action: "Seznámit se",
    href: meetHref,
    close: "Zavřít",
  });
  // His window: the panel, whatever size the tab remembers, and no frame.
  bubble.toggle();
  expect(last()?.layout).toBe("panel");
  expect(last()?.frame).toBeNull();
  expect(last()?.launcher).toMatchObject({
    expanded: true,
    badge: null,
    label: "Buddy",
  });
  expect(log.focus).toEqual(["frame"]);
  // Nothing of a frame counts meanwhile.
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(last()?.layout).toBe("panel");
  // Escape closes it, and the 1 is back.
  expect(bubble.escape()).toBe(true);
  expect(last()?.layout).toBe("closed");
  expect(last()?.launcher.badge).toBe("1");
  // In English.
  page.meeting = { step: "introduce", href: meetHref, lang: "en" };
  bubble.changed();
  expect(last()?.meeting).toMatchObject({
    hello: "Hi, I'm your Buddy.",
    line: "Let's get to know each other, so I\u00a0know what to call you.",
    action: "Meet Buddy",
    close: "Close",
  });
  expect(last()?.launcher.label).toBe("Buddy, 1 new message");
  // The meeting is over while his hello shows: the window closes; it never
  // turns into the frame by itself.
  bubble.toggle();
  expect(last()?.layout).toBe("panel");
  page.meeting = null;
  bubble.update();
  expect(last()?.layout).toBe("closed");
  expect(last()?.meeting).toBeNull();
  expect(last()?.frame).toBeNull();
  expect(last()?.launcher).toMatchObject({ badge: null, label: "Buddy" });
  // From now on the launcher opens his conversation, in the remembered size.
  bubble.toggle();
  expect(last()?.frame).not.toBeNull();
  expect(last()?.layout).toBe("fullscreen");
});

test("a frame made before the meeting came back stays hidden: it neither resizes his hello nor asks for an explanation, and his 1 waits while he is out", () => {
  const { bubble, page, last, fromFrame, log } = fakeBubble();
  bubble.update();
  // His conversation was open once, so its frame exists.
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  bubble.toggle();
  expect(last()?.frame).not.toBeNull();
  // His step needs the meeting again (a persona confirmed anew).
  page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
  bubble.changed();
  bubble.toggle();
  expect(last()?.meeting).not.toBeNull();
  expect(last()?.layout).toBe("panel");
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(last()?.layout).toBe("panel");
  fromFrame({
    type: "lazurio.guide.play",
    v: 1,
    explainer: principleIds[0],
  });
  expect(log.played).toEqual([]);
  // While Buddy is out presenting the guide his launcher waits empty, its 1
  // too.
  bubble.toggle();
  expect(last()?.launcher.badge).toBe("1");
  bubble.guideOut(true);
  expect(last()?.launcher).toMatchObject({ away: true, badge: null });
  bubble.guideOut(false);
  expect(last()?.launcher.badge).toBe("1");
});

test("the Launchpad opens his window at the meeting's end and lifts the launcher over its dialog; the frame still opens nothing (F60's addendum of 2026-10-26)", () => {
  const { bubble, last, log, fromFrame } = fakeBubble();
  bubble.update();
  // Opened as the person's click opens it, the frame made the first time.
  expect(bubble.open()).toBe(true);
  expect(last()?.layout).toBe("panel");
  expect(last()?.frame).not.toBeNull();
  expect(log.focus).toEqual(["frame"]);
  // Open already: it stays open, never closes.
  const drawn = log.drawn.length;
  expect(bubble.open()).toBe(true);
  expect(last()?.layout).toBe("panel");
  expect(log.drawn.length).toBe(drawn);
  // The frame asks for a size of a window the person closed: nothing opens.
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "panel" });
  expect(last()?.layout).toBe("closed");
  // The launcher rises over the Launchpad's dialog and comes back, drawn
  // once for each change.
  bubble.spotlight(true);
  expect(last()?.launcher.spot).toBe(true);
  const lifted = log.drawn.length;
  bubble.spotlight(true);
  expect(log.drawn.length).toBe(lifted);
  bubble.spotlight(false);
  expect(last()?.launcher.spot).toBe(false);
  // Without his origin there is nothing to open.
  const none = fakeBubble({ origin: null });
  none.bubble.update();
  expect(none.bubble.open()).toBe(false);
  expect(none.log.drawn.every((model) => model === null)).toBe(true);
});

test("his 1, his hello and the lift in the bubble's own styles: the design system's red and blue, the launcher's own corner as a popover, no motion where less is asked for", async () => {
  expect(buddyBubbleCss).toContain(
    ".launcher { position: fixed; inset: auto var(--buddy-x) var(--buddy-y) auto;",
  );
  // A popover's own place never applies.
  expect(buddyBubbleCss).toMatch(/\.launcher \{[^}]*margin: 0;/);
  expect(buddyBubbleCss).toMatch(/\.launcher \{[^}]*overflow: visible;/);
  expect(buddyBubbleCss).toMatch(
    /\.badge \{[^}]*background: var\(--lz-red-500\);/,
  );
  expect(buddyBubbleCss).toContain(".badge[hidden] { display: none; }");
  expect(buddyBubbleCss).toMatch(
    /\.launcher\[data-spot\] \{[^}]*0 0 0 2px var\(--lz-blue-500\)[^}]*pointer-events: none;/,
  );
  expect(buddyBubbleCss).toContain(
    '.window[data-meeting="shown"] iframe { display: none; }',
  );
  expect(buddyBubbleCss).toContain(
    ".launcher[data-spot], .launcher[data-spot]::after { animation: none; }",
  );
  // The view lifts the launcher as a manual popover, after the page's own
  // dialog, and lets it back; the element hands the Launchpad only this and
  // the opening, which goes through the bubble.
  const view = await readFile("src/shell/buddy-element.ts", "utf8");
  expect(view).toContain('launcher.setAttribute("popover", "manual");');
  expect(view).toContain("launcher.showPopover();");
  expect(view).toContain("launcher.hidePopover();");
  expect(view).toContain('launcher.removeAttribute("popover");');
  const elements = await readFile("src/shell/elements.ts", "utf8");
  expect(elements).toContain(
    "return this.shows() ? (this.bubble?.open() ?? false) : false;",
  );
  expect(elements).toContain("this.bubble?.spotlight(on);");
  // A link of his hello on this page's own origin is announced first, as the
  // rail's links are; anywhere else it navigates the page.
  expect(elements).toContain(
    "if (plainClick(event) && target.origin === location.origin) {",
  );
  expect(elements).toContain(
    ["detail: { href: `$", "{target.pathname}$", "{target.hash}` },"].join(""),
  );
});

test("Buddy GEN4's sign on the launcher: a badge and words per state, none while quiet, open or out, and never over the meeting's 1", () => {
  const { bubble, page, last } = fakeBubble();
  const sign = (state: ShellBuddySignal["state"]): ShellBuddySignal => ({
    state,
    since: "2026-11-19T16:00:00.000Z",
    request: state === "waiting" ? { kind: "question" } : null,
    startedBy: "person",
  });
  bubble.update();
  // No sign followed: the plain launcher.
  expect(last()?.launcher.sign).toBeNull();
  expect(last()?.launcher.badge).toBeNull();
  const shown: [ShellBuddySignal["state"], string | null, string][] = [
    ["waiting", "?", "Buddy na vás čeká"],
    ["failed", "!", "Buddy: něco se nepovedlo"],
    ["answered", "", "Buddy odpověděl"],
    ["unavailable", "", "Buddy teď není dostupný"],
    ["quiet", null, "Buddy"],
  ];
  for (const [state, badge, label] of shown) {
    page.signal = sign(state);
    bubble.update();
    expect({
      state,
      sign: last()?.launcher.sign,
      badge: last()?.launcher.badge,
      label: last()?.launcher.label,
    }).toEqual({
      state,
      sign: state === "quiet" ? null : state,
      badge,
      label,
    });
  }
  // A sign the page cannot read is drawn as unavailable, never as quiet:
  // the shell's parser and the stream give `unavailable`, which shows.
  page.signal = sign("unavailable");
  bubble.update();
  expect(last()?.launcher.sign).toBe("unavailable");
  // While his window shows or he is out, the launcher says nothing more.
  page.signal = sign("waiting");
  bubble.toggle();
  expect(last()?.launcher.sign).toBeNull();
  bubble.toggle();
  expect(last()?.launcher.sign).toBe("waiting");
  bubble.guideOut(true);
  expect(last()?.launcher.sign).toBeNull();
  bubble.guideOut(false);
  // Before the meeting his "1" stays, whatever a sign says.
  page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
  bubble.update();
  expect(last()?.launcher).toMatchObject({ badge: "1", sign: null });
});

test("the launcher's menu stands beside the launcher where it is, moved or not, and within the viewport", () => {
  const viewport = { width: 1280, height: 760 };
  const menu = { width: 200, height: 44 };
  const launcher = (left: number, top: number) => ({
    left,
    top,
    width: 58,
    height: 58,
  });
  // At home in the bottom right corner: above him, right edges together.
  expect(buddyMenuPlace(launcher(1198, 678), menu, viewport)).toEqual({
    left: 1056,
    top: 626,
  });
  // Moved to the top left: below him, and never off the left edge.
  expect(buddyMenuPlace(launcher(4, 4), menu, viewport)).toEqual({
    left: 8,
    top: 70,
  });
  // On a phone, against the right edge and a short viewport.
  expect(
    buddyMenuPlace(
      launcher(330, 20),
      { width: 260, height: 44 },
      {
        width: 390,
        height: 100,
      },
    ),
  ).toEqual({ left: 122, top: 48 });
  // A menu wider than the viewport still starts at its margin.
  expect(
    buddyMenuPlace(
      launcher(300, 300),
      { width: 500, height: 44 },
      {
        width: 390,
        height: 760,
      },
    ).left,
  ).toBe(8);
});

// F60's addendum of 2026-12-30 over that of 2026-12-09: his picture tells
// whether Buddy is available from this page; it loads only where his T3 Code
// answers, this browser has a session at his Osobní Prostředí and the network
// reaches it. Until that is known nothing is on the page; known not to, he
// stands greyed and his window explains, with no frame. Before the meeting
// the bubble shows as it did, since his step there needs no T3 Code yet.
test("not known yet: nothing on the page and no click opens anything; not reached: greyed, and his window explains without a frame; reached, his frame", () => {
  const { bubble, last, log, page } = fakeBubble();
  page.reaches = null;
  bubble.update();
  // Not known yet: drawn for the picture's sake, but not shown.
  expect(last()?.shown).toBe(false);
  expect(last()?.launcher.outOfReach).toBeNull();
  bubble.toggle();
  expect(last()?.layout).toBe("closed");
  expect(last()?.frame).toBeNull();
  // The picture failed: greyed, closed, named for what a click does.
  bubble.reachability(false);
  expect(last()).toMatchObject({ shown: true, layout: "closed", frame: null });
  expect(last()?.launcher).toMatchObject({
    outOfReach: "silent",
    label: "Buddy teď neodpovídá, zkusit znovu",
  });
  bubble.toggle();
  expect(last()).toMatchObject({ layout: "panel", frame: null, meeting: null });
  expect(last()?.outOfReach).toMatchObject({
    title: "Buddy teď neodpovídá",
    retry: "Zkusit znovu",
    busy: false,
  });
  expect(log.focus.at(-1)).toBe("frame");
  expect(bubble.inView()).toBe(true);
  // The person does not look at his answers, so notices are not held back.
  expect(bubble.windowShown()).toBe(false);
  expect(bubble.escape()).toBe(true);
  expect(last()?.layout).toBe("closed");
  expect(log.focus.at(-1)).toBe("launcher");
  // It loaded after all: in colours, and a click opens the frame.
  bubble.reachability(true);
  expect(last()).toMatchObject({ shown: true, layout: "closed" });
  expect(last()?.launcher).toMatchObject({ outOfReach: null, label: "Buddy" });
  expect(last()?.outOfReach).toBeNull();
  bubble.toggle();
  expect(last()?.frame).not.toBeNull();
  expect(last()?.layout).not.toBe("closed");
});

test("in another network: greyed at once, no check and never a frame; every open explains, with nothing to try again", () => {
  const asked: number[] = [];
  const { bubble, last, log, page, waits } = fakeBubble({
    probe: (probe) => asked.push(probe),
  });
  page.otherNetwork = true;
  // Nothing told yet, and a sign of his that must not cover it.
  page.reaches = null;
  page.signal = {
    state: "waiting",
    since: null,
    request: null,
    startedBy: null,
  } as ShellBuddySignal;
  bubble.update();
  expect(last()?.shown).toBe(true);
  expect(last()?.launcher).toMatchObject({
    outOfReach: "network",
    label: "Buddy sem nedosáhne, více informací",
    badge: null,
    sign: null,
  });
  // His picture loads on a device in both networks, and changes nothing.
  bubble.reachability(true);
  bubble.returned();
  expect(last()?.launcher.outOfReach).toBe("network");
  for (const open of [
    () => bubble.toggle(),
    () => void bubble.open(),
  ] as const) {
    open();
    expect(last()).toMatchObject({ layout: "panel", frame: null });
    expect(last()?.outOfReach).toMatchObject({
      title: "Buddy sem nedosáhne",
      retry: null,
      close: "Zavřít",
    });
    bubble.retry();
    bubble.toggle();
    expect(last()?.layout).toBe("closed");
  }
  expect(log.opened.map(({ open }) => open)).toEqual([
    true,
    false,
    true,
    false,
  ]);
  expect(asked).toEqual([]);
  expect(waits.size).toBe(0);
  expect(log.posted).toEqual([]);
  // The account's fresh answer says otherwise: he starts unknown again.
  page.otherNetwork = false;
  page.signal = null;
  bubble.update();
  expect(last()?.shown).toBe(false);
  bubble.reachability(true);
  bubble.toggle();
  bubble.reachability(true, asked.at(-1));
  expect(last()?.frame).not.toBeNull();
  // And the other way round: an open window goes, its frame with it.
  page.otherNetwork = true;
  bubble.update();
  expect(last()).toMatchObject({ layout: "closed", frame: null });
  expect(waits.size).toBe(0);
});

test("his frame does not say ready in time: the window explains in its place, as the panel; a late ready brings his window back", () => {
  for (const size of ["panel", "fullscreen"] as const) {
    const session = memory();
    session.setItem(buddyLayoutKey, size);
    const fake = fakeBubble({ session });
    const { bubble, last, log, fromFrame, contexts, waits, waitedOut } = fake;
    bubble.update();
    bubble.toggle();
    expect(last()?.layout).toBe(size);
    const frame = last()?.frame;
    waitedOut();
    // The frame stays, hidden, so that it may still answer.
    expect(last()).toMatchObject({ layout: "panel", frame });
    expect(last()?.launcher.outOfReach).toBe("silent");
    expect(last()?.outOfReach?.title).toBe("Buddy teď neodpovídá");
    expect(log.opened.map(({ open }) => open)).toEqual([true]);
    fromFrame({ type: "lazurio.buddy.ready", v: 1 });
    expect(last()).toMatchObject({ layout: size, frame, outOfReach: null });
    expect(last()?.launcher.outOfReach).toBeNull();
    expect(contexts()).toHaveLength(1);
    expect(waits.size).toBe(0);
    // Closed meanwhile, the late ready opens nothing.
    const closed = fakeBubble({ session });
    closed.bubble.update();
    closed.bubble.toggle();
    closed.bubble.toggle();
    closed.waitedOut();
    expect(closed.last()).toMatchObject({ layout: "closed" });
    expect(closed.last()?.launcher.outOfReach).toBe("silent");
    closed.fromFrame({ type: "lazurio.buddy.ready", v: 1 });
    expect(closed.last()?.layout).toBe("closed");
    expect(closed.last()?.launcher.outOfReach).toBeNull();
  }
  // Ready in time: nothing is waited for any more.
  const prompt = fakeBubble();
  prompt.bubble.update();
  prompt.bubble.toggle();
  prompt.fromFrame({ type: "lazurio.buddy.ready", v: 1 });
  expect(prompt.waits.size).toBe(0);
  expect(prompt.last()?.launcher.outOfReach).toBeNull();
});

test("try again: busy while it checks; a yes makes the silent frame anew, a no explains again, and a window closed meanwhile stays closed", () => {
  const asked: number[] = [];
  const { bubble, last, log, waitedOut } = fakeBubble({
    probe: (probe) => asked.push(probe),
  });
  bubble.update();
  bubble.toggle();
  bubble.reachability(true, asked.at(-1));
  waitedOut();
  bubble.retry();
  bubble.retry();
  expect(asked).toHaveLength(2);
  expect(last()?.outOfReach).toMatchObject({ retry: "Zkouším…", busy: true });
  const before = log.drawn.length;
  bubble.reachability(true, asked.at(-1));
  // Drawn once without a frame, so that the view makes another.
  expect(log.drawn.slice(before).map((model) => model?.frame != null)).toEqual([
    false,
    true,
  ]);
  expect(last()?.outOfReach).toBeNull();
  waitedOut();
  bubble.retry();
  bubble.reachability(false, asked.at(-1));
  expect(last()).toMatchObject({ layout: "panel" });
  expect(last()?.outOfReach).toMatchObject({ busy: false });
  bubble.retry();
  bubble.toggle();
  bubble.reachability(true, asked.at(-1));
  expect(last()?.layout).toBe("closed");
});

test("lost while his window shows: the window closes and he is greyed; another origin starts unknown again", () => {
  const { bubble, last, page } = fakeBubble();
  bubble.update();
  bubble.toggle();
  expect(last()?.layout).not.toBe("closed");
  bubble.reachability(false);
  expect(last()?.layout).toBe("closed");
  expect(last()?.launcher.outOfReach).toBe("silent");
  page.reaches = null;
  page.origin = "https://buddy.other.lazurio.io";
  bubble.update();
  expect(last()?.shown).toBe(false);
  expect(last()?.frame).toBeNull();
});

test("before the meeting the bubble shows whether or not his picture loads", () => {
  const { bubble, last, page } = fakeBubble();
  page.reaches = false;
  page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
  bubble.update();
  expect(last()?.shown).toBe(true);
  expect(last()?.launcher.badge).toBe("1");
  expect(last()?.launcher.outOfReach).toBeNull();
  bubble.toggle();
  expect(last()?.layout).toBe("panel");
  expect(last()?.meeting?.step).toBe("introduce");
  expect(last()?.outOfReach).toBeNull();
  // The meeting over, he is not reached here: greyed.
  page.meeting = null;
  bubble.changed();
  expect(last()?.launcher.outOfReach).toBe("silent");
  expect(last()?.layout).toBe("closed");
});

// Review of #1253: every open waits for its own fresh probe, so a tailnet
// turned on or lost is noticed there; only the answer to that probe opens
// the window, never an earlier probe's, another origin's or the picture's
// own load; the page's own opens (`open`) pass the same gate.
test("a click before the answer opens nothing; a yes opens the frame, a no explains without one", () => {
  const asked: number[] = [];
  const reachedOk = fakeBubble({ probe: (probe) => asked.push(probe) });
  reachedOk.bubble.update();
  reachedOk.bubble.toggle();
  expect(asked).toHaveLength(1);
  expect(reachedOk.last()?.frame ?? null).toBeNull();
  expect(reachedOk.last()?.layout).toBe("closed");
  reachedOk.bubble.reachability(true, asked[0]);
  expect(reachedOk.last()?.frame).not.toBeNull();
  expect(reachedOk.last()?.meeting).toBeNull();

  const reachedNot = fakeBubble({ probe: (probe) => asked.push(probe) });
  reachedNot.bubble.update();
  reachedNot.bubble.toggle();
  reachedNot.bubble.reachability(false, asked.at(-1));
  expect(reachedNot.last()?.frame ?? null).toBeNull();
  expect(reachedNot.last()?.meeting).toBeNull();
  expect(reachedNot.last()?.layout).toBe("panel");
  expect(reachedNot.last()?.outOfReach).not.toBeNull();
});

test("every open asks afresh: lost right after an answer, he is greyed; turned on again, coming back brings his colours", () => {
  const asked: number[] = [];
  const { bubble, last } = fakeBubble({ probe: (probe) => asked.push(probe) });
  bubble.update();
  bubble.toggle();
  bubble.reachability(true, asked.at(-1));
  expect(last()?.frame).not.toBeNull();
  bubble.toggle(); // closes
  // Lost a second later: the next open asks again and explains.
  bubble.toggle();
  expect(asked).toHaveLength(2);
  bubble.reachability(false, asked.at(-1));
  expect(last()?.launcher.outOfReach).toBe("silent");
  expect(last()?.layout).toBe("panel");
  // The click that closes it asks nothing.
  bubble.toggle();
  expect(asked).toHaveLength(2);
  // Turned on again, the person comes back to the page: asked once, and a
  // yes brings his colours back, closed.
  bubble.returned();
  expect(asked).toHaveLength(3);
  bubble.returned();
  expect(asked).toHaveLength(3);
  bubble.reachability(true, asked.at(-1));
  expect(last()?.launcher.outOfReach).toBeNull();
  expect(last()?.layout).toBe("closed");
  bubble.toggle();
  expect(asked).toHaveLength(4);
  bubble.reachability(true, asked.at(-1));
  expect(last()?.layout).not.toBe("closed");
});

test("only the answer to this open's probe opens the window: not the picture's load, not an earlier probe, not another origin's", () => {
  const asked: number[] = [];
  const { bubble, last, page } = fakeBubble({
    probe: (probe) => asked.push(probe),
  });
  bubble.update();
  bubble.toggle();
  const first = asked.at(-1) as number;
  // The picture's own (cached) load says yes while the probe is pending.
  bubble.reachability(true);
  expect(last()?.layout).toBe("closed");
  expect(last()?.frame ?? null).toBeNull();
  // The probe's yes opens.
  bubble.reachability(true, first);
  expect(last()?.layout).not.toBe("closed");
  bubble.toggle(); // closes
  // A later open; the earlier probe's late no changes nothing.
  bubble.toggle();
  const second = asked.at(-1) as number;
  expect(second).not.toBe(first);
  bubble.reachability(false, first);
  expect(last()?.layout).toBe("closed");
  expect(last()?.shown).toBe(true);
  // Another origin: the earlier origin's probe answers nothing.
  page.origin = "https://buddy.other.lazurio.io";
  bubble.update();
  bubble.reachability(true, second);
  expect(last()?.frame ?? null).toBeNull();
  expect(last()?.layout).toBe("closed");
});

test("the page's own open (a notice, the end of the meeting) passes the same gate", () => {
  const asked: number[] = [];
  const { bubble, last } = fakeBubble({ probe: (probe) => asked.push(probe) });
  bubble.update();
  expect(bubble.open()).toBe(true);
  expect(asked).toHaveLength(1);
  expect(last()?.frame ?? null).toBeNull();
  // A second open while it waits asks nothing more.
  expect(bubble.open()).toBe(true);
  expect(asked).toHaveLength(1);
  bubble.reachability(false, asked[0]);
  expect(last()?.outOfReach?.title).toBe("Buddy teď neodpovídá");
  expect(last()?.layout).toBe("panel");
  expect(last()?.frame ?? null).toBeNull();
});

test("coming back asks only while Buddy is not available here; its yes opens his frame only in place of an explanation that shows", () => {
  const asked: number[] = [];
  const { bubble, last, page } = fakeBubble({
    probe: (probe) => asked.push(probe),
  });
  bubble.update();
  // Available: coming back asks nothing.
  bubble.returned();
  expect(asked).toHaveLength(0);
  bubble.reachability(false);
  expect(last()?.launcher.outOfReach).toBe("silent");
  // Back from his page: a fresh probe; its no keeps him greyed.
  bubble.returned();
  expect(asked).toHaveLength(1);
  bubble.reachability(false, asked.at(-1));
  expect(last()?.launcher.outOfReach).toBe("silent");
  // Signed in there: back again, the yes brings his colours, closed.
  bubble.returned();
  expect(asked).toHaveLength(2);
  bubble.reachability(true, asked.at(-1));
  expect(last()?.launcher.outOfReach).toBeNull();
  expect(last()?.layout).toBe("closed");
  expect(last()?.frame ?? null).toBeNull();
  // Behind an explanation that shows, the yes brings him in its place.
  const open = fakeBubble({ probe: (probe) => asked.push(probe) });
  open.bubble.update();
  open.bubble.toggle();
  open.bubble.reachability(false, asked.at(-1));
  open.bubble.returned();
  open.bubble.reachability(true, asked.at(-1));
  expect(open.last()?.frame).not.toBeNull();
  expect(open.last()?.outOfReach).toBeNull();
  asked.length = 2;
  // Not known yet is not "not available": coming back asks nothing.
  page.reaches = null;
  page.origin = "https://buddy.other.lazurio.io";
  bubble.update();
  bubble.returned();
  expect(asked).toHaveLength(2);
});

// Review of #1552: lost while an explanation the frame asked for plays, his
// window does not return when it ends, and a later yes brings his colours
// back closed.
test("lost during an explanation the frame asked for: its end opens nothing, and his colours return closed", () => {
  for (const size of ["panel", "fullscreen"] as const) {
    const asked: number[] = [];
    const session = memory();
    session.setItem(buddyLayoutKey, size);
    const { bubble, last, fromFrame } = fakeBubble({
      session,
      probe: (probe) => asked.push(probe),
    });
    bubble.update();
    bubble.toggle();
    bubble.reachability(true, asked.at(-1));
    expect(last()?.layout).toBe(size);
    fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
    expect(last()?.layout).toBe("closed");
    bubble.reachability(false);
    expect(last()?.launcher.outOfReach).toBe("silent");
    bubble.guided({ type: "started", explainer: "files" });
    bubble.guided({ type: "done", explainer: "files" });
    expect(last()?.layout).toBe("closed");
    bubble.returned();
    bubble.reachability(true, asked.at(-1));
    expect(last()?.shown).toBe(true);
    expect(last()?.layout).toBe("closed");
  }
});

test("the view keeps a bubble hidden until it is known whether Buddy reaches the page, and its picture loading", async () => {
  const view = await readFile("src/shell/buddy-element.ts", "utf8");
  expect(view).toContain("bubble.hidden = !model.shown;");
  expect(buddyBubbleCss).toContain(".bubble[hidden] { display: none; }");
});

test("the card's missing action is hidden by the stylesheet too", () => {
  expect(buddyBubbleCss).toContain(".meet-action[hidden] { display: none; }");
});

// F60's addendum of 2026-12-27: the page hears when his window comes into
// view and leaves it, whoever caused it, and may close it. The element's
// `open` and its event over these are in
// tests/shell-buddy-window-browser.test.ts.
test("the page hears every change of his window once, after the focus moved, and none between the panel and full screen", () => {
  const { bubble, log, page, fromFrame } = fakeBubble();
  const heard = () => log.opened.splice(0);
  bubble.update();
  expect(heard()).toEqual([]);
  bubble.toggle();
  expect(bubble.inView()).toBe(true);
  expect(heard()).toEqual([{ open: true, focus: "frame" }]);
  bubble.toggle();
  expect(bubble.inView()).toBe(false);
  expect(heard()).toEqual([{ open: false, focus: "launcher" }]);
  // Full screen and back, by the frame and by Escape; then Escape closes.
  bubble.toggle();
  heard();
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "panel" });
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "fullscreen" });
  expect(bubble.inView()).toBe(true);
  bubble.escape();
  bubble.changed();
  expect(heard()).toEqual([]);
  bubble.escape();
  expect(heard()).toEqual([{ open: false, focus: "launcher" }]);
  // The frame's own close.
  bubble.toggle();
  fromFrame({ type: "lazurio.buddy.layout", v: 1, mode: "closed" });
  expect(heard().map(({ open }) => open)).toEqual([true, false]);
  // An explanation the frame asked for: the window steps aside and returns.
  bubble.toggle();
  heard();
  fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  expect(heard().map(({ open }) => open)).toEqual([false]);
  page.playing = null;
  bubble.guided({ type: "done", explainer: "files" });
  expect(heard().map(({ open }) => open)).toEqual([true]);
  // The host hides the element and shows it again.
  page.hidden = true;
  bubble.changed();
  expect(bubble.inView()).toBe(false);
  page.hidden = false;
  bubble.changed();
  expect(heard().map(({ open }) => open)).toEqual([false, true]);
});

test("the page hears his window go when Buddy is lost: his origin, his availability, or the meeting's hello", () => {
  const lost: readonly ((fake: ReturnType<typeof fakeBubble>) => void)[] = [
    ({ bubble, page }) => {
      page.origin = null;
      bubble.update();
    },
    ({ bubble }) => bubble.reachability(false),
    ({ bubble, page }) => {
      page.meeting = { step: "introduce", href: meetHref, lang: "cs" };
      bubble.changed();
    },
  ];
  for (const lose of lost) {
    const fake = fakeBubble();
    fake.bubble.update();
    fake.bubble.toggle();
    lose(fake);
    expect(fake.bubble.inView()).toBe(false);
    expect(fake.log.opened.map(({ open }) => open)).toEqual([true, false]);
  }
});

test("the page closes his window: no focus moves, the frame stays, a closed one stays as it is", () => {
  const { bubble, last, log, page, fromFrame } = fakeBubble();
  bubble.update();
  bubble.close();
  expect(log.opened).toEqual([]);
  bubble.toggle();
  const frame = last()?.frame;
  bubble.close();
  expect(last()).toMatchObject({ layout: "closed", frame });
  expect(log.focus).toEqual(["frame"]);
  expect(log.opened.map(({ open }) => open)).toEqual([true, false]);
  bubble.close();
  expect(log.opened).toHaveLength(2);
  // Opened over an explanation the frame asked for and closed by the page:
  // the explanation's end does not bring it back.
  bubble.toggle();
  fromFrame({ type: "lazurio.guide.play", v: 1, explainer: "files" });
  bubble.open();
  bubble.close();
  page.playing = null;
  bubble.guided({ type: "done", explainer: "files" });
  expect(last()?.layout).toBe("closed");
});
