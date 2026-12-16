import { expect, test } from "bun:test";
import { aiSignInAfterReading } from "../src/launchpad/ai-sign-in";
import type { ContentItem, ContentList } from "../src/launchpad/content-client";
import type { ContentFact } from "../src/launchpad/content-view";
import { tourStop } from "../src/launchpad/first-run";
import { messages } from "../src/launchpad/messages";
import { pageRoute } from "../src/launchpad/routes";
import {
  type AiAction,
  carriesOrganization,
  firstChatHref,
  optionalRows,
  type StartFacts,
  startCount,
  startView,
} from "../src/launchpad/start-view";
import {
  bitwardenGuide,
  offersBitwarden,
  type VaultPageModel,
  type VaultPagePerson,
} from "../src/launchpad/vault-page-view";
import {
  type AiProviderReading,
  type AiServices,
  aiState,
} from "../src/tools/ai";
import type { VaultStatus } from "../src/vault/flow";

// Nastavení → Začínáme (root decision 0201 points 1-3; the wireframe's
// `screens/Start.tsx`, prototypes-lazurio 1eefc3d): the three basics checked
// from live facts in the order AI → GitHub → content, GitHub offered only
// after AI, the count, and the optional rows.

const cs = messages("cs");
const en = messages("en");
// The line beneath "Přihlásit kódem" (root decision 0201 point 10, wording
// of 2026-10-22): the setting only for a code ChatGPT's page refuses.
const byCodeHint =
  "Kdyby stránka ChatGPT kód nepřijala, zapněte si přihlášení kódem v nastavení zabezpečení ChatGPT. U pracovního účtu ho povoluje admin jeho pracovního prostoru v ChatGPT.";

const organization: ContentItem = {
  kind: "organization",
  login: "example",
  name: "Example Company",
  state: "absent",
};
const personalspace: ContentItem = {
  kind: "personalspace",
  login: "octocat",
  state: "absent",
};
const listOf = (...items: ContentItem[]): ContentList => ({
  allowed: true,
  items,
});
const missing = (item: ContentItem): ContentFact => ({
  state: "missing",
  item,
});

const available: AiProviderReading[] = [
  { provider: "codex", state: "signed-out" },
  { provider: "claude", state: "signed-out" },
  { provider: "antigravity", state: "signed-out" },
];
const choices = (copy = cs): AiAction => ({
  kind: "choose",
  rows: [
    {
      provider: "codex",
      name: "Codex (ChatGPT)",
      status: null,
      label: copy.startAiSignInChatgpt,
      codeHint: copy.startAiByCodeSetting,
      primary: true,
    },
    {
      provider: "claude",
      name: "Claude",
      status: null,
      label: copy.startAiSignInClaude,
    },
    {
      provider: "antigravity",
      name: "Antigravity",
      status: copy.startAiChatPath,
      label: null,
    },
  ],
});
const facts = (overrides: Partial<StartFacts> = {}): StartFacts => ({
  preset: "hosted-organization-personal",
  ai: "missing",
  aiReading: { state: "missing", providers: available },
  github: "missing",
  githubLogin: null,
  content: missing(organization),
  list: listOf(organization),
  ...overrides,
});

test("a new work Environment: AI now, GitHub after it, the content after GitHub", () => {
  const view = startView(facts(), cs);
  expect(view).toEqual({
    intro: "Hotovo 0 ze 3 kroků.",
    done: 0,
    total: 3,
    steps: [
      // Provider rows carry the sign-in options.
      { basic: "ai", mark: "now", title: "Připojit AI", status: null },
      // What GitHub is for; its number says it comes after AI.
      {
        basic: "github",
        mark: "later",
        title: "GitHub",
        status: "Nepřipojeno",
      },
      {
        basic: "content",
        mark: "later",
        title: "Stáhnout Example Company",
        status: null,
      },
    ],
    // "Připojit" is there, disabled until an agent can help.
    github: { enabled: false },
    // ChatGPT or Claude, nothing said before them; beneath them ChatGPT by
    // code with the setting it needs (root decision 0201 point 10).
    ai: choices(),
    // No Buddy on a work Environment (decision F65).
    buddy: null,
  });
});

test("the AI step keeps accounts and actions with their providers", () => {
  const ai = (overrides: Partial<StartFacts>) =>
    startView(facts(overrides), cs)?.steps[0];
  const view = startView(
    facts({
      ai: "connected",
      chat: "https://chat.example.com",
      aiReading: {
        state: "connected",
        providers: [
          {
            provider: "codex",
            state: "signed-in",
            method: "chatgpt",
            account: "a@example.com",
          },
          { provider: "claude", state: "signed-in", account: "b@example.com" },
          {
            provider: "antigravity",
            state: "signed-in",
            account: "c@example.com",
          },
        ],
      },
    }),
    cs,
  );
  expect(view?.steps[0]).toEqual({
    basic: "ai",
    mark: "done",
    title: "Připojit AI",
    status: null,
  });
  expect(view?.ai).toMatchObject({
    kind: "choose",
    rows: [
      {
        provider: "codex",
        status: "Připojeno: a@example.com",
        label: cs.startAiSignOut,
        action: "sign-out",
      },
      {
        provider: "claude",
        status: "Připojeno: b@example.com",
        label: cs.startAiSignOut,
        action: "sign-out",
      },
      {
        provider: "antigravity",
        status: `Připojeno: c@example.com · ${cs.startAiChatPath}`,
        chat: "https://chat.example.com",
        label: cs.startAiOpenChat,
      },
    ],
  });
  expect(
    startView(
      facts({
        ai: "connected",
        aiReading: {
          state: "connected",
          providers: [
            { provider: "codex", state: "signed-in", method: "api-key" },
          ],
        },
      }),
      en,
    )?.ai,
  ).toMatchObject({ rows: [{ status: "Connected: OpenAI API key" }] });
  expect(ai({ ai: "unknown", aiReading: null })?.status).toBe(
    "Nepodařilo se ověřit, jestli tu AI funguje.",
  );
  expect(ai({ ai: "loading", aiReading: null })?.status).toBe("Ověřuji…");
  // An AI that could not be read does not hold GitHub back.
  expect(
    startView(facts({ ai: "unknown", aiReading: null }), cs)?.github,
  ).toEqual({ enabled: true });
});

test("Getting started offers each provider with its own sign-in method", () => {
  const step = (overrides: Partial<StartFacts>, copy = cs) => {
    const view = startView(facts(overrides), copy);
    if (!view) throw new Error("Missing onboarding");
    return view;
  };
  for (const copy of [cs, en]) {
    for (const aiPlace of ["panel", "own"] as const)
      expect(step({ aiPlace }, copy).ai).toEqual(choices(copy));
    expect(
      step({ aiPlace: "none", chat: "https://chat.example.com" }, copy).ai,
    ).toMatchObject({
      rows: [
        { label: null, status: copy.startAiNoBrowser },
        { label: null, status: copy.startAiNoBrowser },
        { label: copy.startAiOpenChat, chat: "https://chat.example.com" },
      ],
    });
  }
  expect(step({ ai: "unknown", aiReading: null }).ai).toEqual({
    kind: "choose",
    rows: [],
  });
  // Still checking: nothing offered yet.
  expect(step({ ai: "loading", aiReading: null }).ai).toEqual({ kind: "none" });
});

test("Připojit AI while signing in: where to finish it, the panel again, Zrušit, and the code of Claude's code page", () => {
  const step = (overrides: Partial<StartFacts>, copy = cs) => {
    const view = startView(facts(overrides), copy);
    return {
      status: view?.steps[0]?.status,
      mark: view?.steps[0]?.mark,
      ai: view?.ai,
    };
  };
  const session = "0123456789abcdef0123456789abcdef";
  expect(
    step({ aiPlace: "panel", aiSignIn: { kind: "starting", tool: "codex" } }),
  ).toEqual({
    status: "Spouštím přihlášení…",
    mark: "now",
    ai: { kind: "signing-in", reopen: null, code: null },
  });
  expect(
    step({
      aiPlace: "panel",
      aiSignIn: {
        kind: "waiting",
        tool: "codex",
        session,
        view: "https://browser.example.lazurio.io/t/0123456789ABCDEF0123456789ABCDEF",
        code: false,
      },
    }),
  ).toEqual({
    status:
      "Dokončete přihlášení k ChatGPT vpravo. Pokud stránka nereaguje, zrušte přihlášení a zvolte „Přihlásit kódem“.",
    mark: "now",
    ai: { kind: "signing-in", reopen: { panel: true }, code: null },
  });
  const page = "https://claude.com/cai/oauth/authorize?code=true";
  expect(
    step(
      {
        aiSignIn: {
          kind: "waiting",
          tool: "claude",
          session,
          url: page,
          code: true,
        },
      },
      en,
    ),
  ).toEqual({
    status: "Finish signing in to Claude in your browser window.",
    mark: "now",
    ai: { kind: "signing-in", reopen: { url: page }, code: { note: null } },
  });
  expect(
    step({
      aiSignIn: {
        kind: "waiting",
        tool: "claude",
        session,
        url: page,
        code: true,
        codeNote: "invalid",
      },
    }).ai,
  ).toEqual({
    kind: "signing-in",
    reopen: { url: page },
    code: {
      note: {
        text: "Toto není celý kód. Zkopírujte ho prosím znovu celý.",
        tone: "warn",
      },
    },
  });
  expect(
    step({ aiSignIn: { kind: "finishing", tool: "claude", session } }),
  ).toEqual({
    status: "Přihlášeno k Claude. Dokončuje se…",
    mark: "now",
    ai: { kind: "none" },
  });
});

test("Připojit AI that did not finish, and a connected one: Zkusit znovu, the accounts, another account, and services that did not read it", () => {
  const view = (overrides: Partial<StartFacts>, copy = cs) =>
    startView(facts(overrides), copy);
  for (const [reason, status] of [
    ["failed", "Přihlášení se nepovedlo. Zkuste to prosím znovu."],
    ["expired", "Přihlášení vypršelo. Zkuste to prosím znovu."],
    [
      "browser-unavailable",
      "Prohlížeč Prostředí přihlašovací stránku neotevřel. Zkuste to prosím znovu.",
    ],
    [
      "no-answer",
      "Lazurio na přihlášení neodpovědělo. Zkuste to prosím znovu.",
    ],
  ] as const) {
    const failed = view({
      aiPlace: "panel",
      aiSignIn: { kind: "failed", tool: "codex", reason },
    });
    expect(failed?.steps[0]).toMatchObject({ mark: "failed", status });
    expect(failed?.ai).toMatchObject({
      kind: "choose",
      rows: [
        {
          provider: "codex",
          label: cs.startAiRetry,
          codeHint: `${cs.startAiCodeFallback} ${byCodeHint}`,
        },
        { provider: "claude", label: cs.startAiSignInClaude },
        { provider: "antigravity" },
      ],
    });
  }
  const connected = {
    ai: "connected" as const,
    aiReading: {
      state: "connected" as const,
      providers: [
        {
          provider: "codex" as const,
          state: "signed-in" as const,
          method: "chatgpt" as const,
          account: "a@example.com",
        },
        { provider: "claude" as const, state: "signed-out" as const },
      ],
    },
    aiPlace: "panel" as const,
  };
  expect(view(connected)?.steps[0]).toEqual({
    basic: "ai",
    mark: "done",
    title: "Připojit AI",
    status: null,
  });
  expect(view(connected)?.ai).toMatchObject({
    rows: [
      {
        status: "Připojeno: a@example.com",
        label: cs.startAiSignOut,
        action: "sign-out",
      },
      { status: null, label: cs.startAiSignInClaude },
    ],
  });
  // Signing out manually shows the signing-out status without hiding completion yet.
  expect(
    view({ ...connected, aiSignIn: { kind: "signing-out", tool: "codex" } })
      ?.steps[0],
  ).toEqual({
    basic: "ai",
    mark: "done",
    title: "Připojit AI",
    status: "Odhlašuji ChatGPT…",
  });
  expect(
    view({ ...connected, aiSignIn: { kind: "signing-out", tool: "codex" } })
      ?.ai,
  ).toEqual({ kind: "signing-out" });
  // A failed sign-out keeps the account visible with why.
  const failedLogout = view({
    ...connected,
    aiSignIn: { kind: "failed", tool: "codex", reason: "logout-failed" },
  });
  expect(failedLogout?.steps[0]).toEqual({
    basic: "ai",
    mark: "done",
    title: "Připojit AI",
    status: null,
    warning: "Odhlášení z ChatGPT se nepovedlo. Zkuste to prosím znovu.",
  });
  expect(failedLogout?.ai).toMatchObject({
    rows: [
      { status: "Připojeno: a@example.com", label: cs.startAiSignOut },
      { status: null, label: cs.startAiSignInClaude },
    ],
  });
  // Chat could not turn the provider on: a clear sentence beside the account.
  expect(
    view({
      ...connected,
      aiSignIn: {
        kind: "signed-in",
        tool: "codex",
        services: {
          appServer: { state: "restarted" },
          t3: { state: "driver-mismatch", mismatches: [] },
        },
      },
    })?.steps[0]?.warning,
  ).toBe("Chat nezapnul Codex. Zkontrolujte poskytovatele v Nastavení Chatu.");
  expect(
    view(
      {
        ...connected,
        aiSignIn: {
          kind: "signed-in",
          tool: "codex",
          services: { t3: { state: "failed", reason: "not-running" } },
        },
      },
      en,
    )?.steps[0]?.warning,
  ).toBe("Chat and Codex start using the sign-in a little later.");
  // T3 Code answered without an enabled instance of it (Pablo's review of
  // #441): said as a failure, not as "later".
  expect(
    view({
      ...connected,
      aiSignIn: {
        kind: "signed-in",
        tool: "claude",
        services: {
          t3: { state: "failed", reason: "not-enabled", providers: ["claude"] },
        },
      },
    })?.steps[0]?.warning,
  ).toBe("Chat nezapnul Claude. Zkontrolujte poskytovatele v Nastavení Chatu.");
  // Codex did not say whether the Organization provides the AI: said
  // without the mechanics (F36's addendum of 2026-10-16).
  expect(
    view({
      aiSignIn: { kind: "failed", tool: "codex", reason: "provider-unknown" },
    })?.steps[0]?.status,
  ).toBe("Přihlášení se nespustilo. Zkuste to prosím znovu.");
  // Chat's default model could not be set after the sign-in (F51's addendum
  // of 2026-11-24, Pablo's reviews of #1232): the sign-in stands, and the
  // step names whose model it was meant to be, which is not always the AI
  // just signed in.
  const chatAfter = (chat: NonNullable<AiServices["chat"]>) => ({
    ...connected,
    aiSignIn: {
      kind: "signed-in" as const,
      tool: "claude" as const,
      services: { t3: { state: "refreshed" as const, providers: [] }, chat },
    },
  });
  for (const state of ["unavailable", "outdated"] as const)
    expect(view(chatAfter({ state, ai: "claude" }))?.steps[0]).toMatchObject({
      mark: "done",
      warning:
        "Přihlášení proběhlo, ale výchozí model Chatu se nepodařilo nastavit na Claude. Nová vlákna můžou začínat na jiném modelu; model vyberte v Chatu.",
    });
  // Codex already signed in: the model meant was ChatGPT's, said as such.
  expect(
    view(chatAfter({ state: "unavailable", ai: "codex" }))?.steps[0]?.warning,
  ).toBe(
    "Přihlášení proběhlo, ale výchozí model Chatu se nepodařilo nastavit na ChatGPT. Nová vlákna můžou začínat na jiném modelu; model vyberte v Chatu.",
  );
  expect(view(chatAfter({ state: "unavailable" }))?.steps[0]?.warning).toBe(
    "Přihlášení proběhlo, ale výchozí model Chatu se nepodařilo nastavit. Nová vlákna můžou začínat na jiném modelu; model vyberte v Chatu.",
  );
  expect(
    view(chatAfter({ state: "unavailable", ai: "claude" }), en)?.steps[0]
      ?.warning,
  ).toBe(
    "You are signed in, but Chat's default model could not be set to Claude. New threads may start on another model; pick the model in Chat.",
  );
  // A Chat that did not turn the provider on says that first.
  expect(
    view({
      ...connected,
      aiSignIn: {
        kind: "signed-in",
        tool: "claude",
        services: {
          t3: { state: "failed", reason: "not-enabled", providers: ["claude"] },
          chat: { state: "unavailable", ai: "claude" },
        },
      },
    })?.steps[0]?.warning,
  ).toBe("Chat nezapnul Claude. Zkontrolujte poskytovatele v Nastavení Chatu.");
  // The recommended model set, or the person's own: nothing to say.
  for (const chat of [
    { state: "managed", ai: "codex" },
    { state: "managed", ai: "claude" },
    { state: "custom" },
  ] as const)
    expect(view(chatAfter(chat))?.steps[0]).not.toHaveProperty("warning");
  // Services that read it, or will by themselves: nothing to say.
  expect(
    view({
      ...connected,
      aiSignIn: {
        kind: "signed-in",
        tool: "codex",
        services: { t3: { state: "not-supported" } },
      },
    })?.steps[0],
  ).not.toHaveProperty("warning");
});

test("a ChatGPT sign-in that no longer works (revoked, expired, stored half): the step says so and offers the sign-in again, by page and by code", () => {
  const lapsed = {
    provider: "codex" as const,
    state: "signed-out" as const,
    lapsed: true as const,
  };
  const choose = {
    kind: "choose",
    rows: [
      {
        provider: "codex",
        label: cs.startAiSignInChatgpt,
        codeHint: byCodeHint,
      },
      { provider: "claude", label: cs.startAiSignInClaude },
    ],
  };
  // The only AI here: the step is to do, with why and both sign-ins.
  const alone = startView(
    facts({
      ai: "missing",
      aiReading: {
        state: "missing",
        providers: [lapsed, { provider: "claude", state: "signed-out" }],
      },
    }),
    cs,
  );
  expect(alone?.steps[0]).toEqual({
    basic: "ai",
    mark: "now",
    title: "Připojit AI",
    status: "Přihlášení k ChatGPT tu už neplatí. Přihlaste se prosím znovu.",
  });
  expect(alone?.ai).toMatchObject(choose);
  expect(
    startView(
      facts({
        ai: "missing",
        aiReading: { state: "missing", providers: [lapsed] },
      }),
      en,
    )?.steps[0]?.status,
  ).toBe("The ChatGPT sign-in here no longer works. Please sign in again.");
  // Claude could not be checked: what Codex said is the one to act on.
  const unknown = startView(
    facts({
      ai: "unknown",
      aiReading: {
        state: "unknown",
        providers: [lapsed, { provider: "claude", state: "unknown" }],
      },
    }),
    cs,
  );
  expect(unknown?.steps[0]?.status).toBe(
    "Přihlášení k ChatGPT tu už neplatí. Přihlaste se prosím znovu.",
  );
  expect(unknown?.ai).toMatchObject(choose);
  // Claude works: the step stays done, with the lapsed warning beside the
  // active account, and Codex requires signing Claude out first.
  const connected = startView(
    facts({
      ai: "connected",
      aiReading: {
        state: "connected",
        providers: [
          lapsed,
          { provider: "claude", state: "signed-in", account: "a@example.com" },
        ],
      },
    }),
    cs,
  );
  expect(connected?.steps[0]).toEqual({
    basic: "ai",
    mark: "done",
    title: "Připojit AI",
    status: null,
    warning: "Přihlášení k ChatGPT tu už neplatí. Přihlaste se prosím znovu.",
  });
  expect(connected?.ai).toMatchObject({
    rows: [
      { label: cs.startAiSignInChatgpt, status: null },
      {
        status: "Připojeno: a@example.com",
        label: cs.startAiSignOut,
        action: "sign-out",
      },
    ],
  });
  // An ordinary sign-out says nothing more than before.
  expect(
    startView(
      facts({
        ai: "missing",
        aiReading: {
          state: "missing",
          providers: [{ provider: "codex", state: "signed-out" }],
        },
      }),
      cs,
    )?.steps[0]?.status,
  ).toBeNull();
});

test("Přihlásit kódem (root decision 0201 point 10): ChatGPT's quieter sign-in by code beneath the two, the code and OpenAI's page while it waits, never for Claude, an active account or a Team Environment", () => {
  const view = (overrides: Partial<StartFacts>, copy = cs) =>
    startView(facts(overrides), copy);
  const session = "0123456789abcdef0123456789abcdef";
  const url = "https://auth.openai.com/codex/device";
  const code = "QX7P-4MZ2K";
  // Beneath the choice, with the setting for a code ChatGPT's page refuses,
  // in both languages.
  expect(en.startAiByCodeSetting).toBe(
    "If the ChatGPT page refuses the code, turn on sign-in with a code in your ChatGPT security settings. For a work account, the admin of its ChatGPT workspace allows it.",
  );
  for (const copy of [cs, en])
    for (const aiPlace of ["panel", "own"] as const)
      expect(view({ aiPlace }, copy)?.ai).toEqual(choices(copy));
  // Starting: the usual line.
  expect(
    view({
      aiPlace: "panel",
      aiSignIn: { kind: "starting", tool: "codex", byCode: true },
    })?.steps[0]?.status,
  ).toBe("Spouštím přihlášení…");
  // While its code waits: what to do, the code and OpenAI's page, Zrušit.
  for (const [copy, status] of [
    [
      cs,
      "Otevřete stránku ChatGPT v kterémkoli prohlížeči, třeba v telefonu, a opište kód. Platí 15 minut.",
    ],
    [
      en,
      "Open the ChatGPT page in any browser, even on your phone, and enter the code. It is valid for 15 minutes.",
    ],
  ] as const) {
    const waiting = view(
      {
        aiPlace: "panel",
        aiSignIn: { kind: "by-code", tool: "codex", session, url, code },
      },
      copy,
    );
    expect(waiting?.steps[0]).toEqual({
      basic: "ai",
      mark: "now",
      title: copy.startAiTitle,
      status,
    });
    expect(waiting?.ai).toEqual({ kind: "by-code", url, code });
  }
  // A sign-in by code that did not finish starts by code again.
  const expired = view({
    aiSignIn: {
      kind: "failed",
      tool: "codex",
      reason: "expired",
      byCode: true,
    },
  });
  expect(expired?.steps[0]?.status).toBe(
    "Přihlášení vypršelo. Zkuste to prosím znovu.",
  );
  expect(expired?.ai).toMatchObject({
    rows: [
      { label: cs.startAiRetry, retryByCode: true },
      { provider: "claude" },
      { provider: "antigravity" },
    ],
  });
  // Never for Claude's sign-in, an active account, a reading under way,
  // an Environment without its browser, or a Team Environment.
  expect(
    view({
      aiSignIn: {
        kind: "waiting",
        tool: "claude",
        session,
        url: "https://claude.com/cai/oauth/authorize",
        code: true,
      },
    })?.ai,
  ).toEqual({
    kind: "signing-in",
    reopen: { url: "https://claude.com/cai/oauth/authorize" },
    code: { note: null },
  });
  expect(
    view({ aiSignIn: { kind: "failed", tool: "claude", reason: "expired" } })
      ?.ai,
  ).toMatchObject({
    rows: [
      { provider: "codex" },
      { provider: "claude", label: cs.startAiRetry },
      { provider: "antigravity" },
    ],
  });
  expect(
    view({
      ai: "connected",
      aiReading: {
        state: "connected",
        providers: [
          { provider: "codex", state: "signed-in", account: "a@example.com" },
          { provider: "claude", state: "signed-out" },
          { provider: "antigravity", state: "signed-out" },
        ],
      },
    })?.ai,
  ).toEqual({
    kind: "choose",
    rows: [
      {
        provider: "codex",
        name: "Codex (ChatGPT)",
        label: cs.startAiSignOut,
        action: "sign-out",
        status: "Připojeno: a@example.com",
      },
      {
        provider: "claude",
        name: "Claude",
        label: cs.startAiSignInClaude,
        status: null,
      },
      {
        provider: "antigravity",
        name: "Antigravity",
        label: null,
        status: cs.startAiChatPath,
      },
    ],
  });
  expect(view({ ai: "loading", aiReading: null })?.ai).toEqual({
    kind: "none",
  });
  expect(view({ aiPlace: "none" })?.ai).toMatchObject({
    rows: [{ label: null }, { label: null }, { status: cs.startAiChatPath }],
  });
  expect(view({ preset: "hosted-organization-team" })).toBeNull();
});

test("GitHub once AI is there, then the content, then all done", () => {
  const withAi = startView(facts({ ai: "connected" }), cs);
  expect(withAi?.steps[1]).toEqual({
    basic: "github",
    mark: "now",
    title: "GitHub",
    status: "Nepřipojeno",
  });
  expect(withAi?.github).toEqual({ enabled: true });
  expect(withAi?.intro).toBe("Hotovo 1 ze 3 kroků.");
  const withGithub = startView(
    facts({ ai: "connected", github: "connected", githubLogin: "octocat" }),
    cs,
  );
  expect(withGithub?.steps[1]).toMatchObject({
    mark: "done",
    status: "Připojeno jako @octocat",
  });
  expect(withGithub?.github).toBeNull();
  expect(withGithub?.steps[2]).toMatchObject({ mark: "now" });
  const stopped = startView(
    facts({
      ai: "connected",
      github: "connected",
      content: {
        state: "failed",
        item: organization,
        job: { id: "job-1", state: "failed", steps: [] },
      },
    }),
    cs,
  );
  expect(stopped?.steps[2]?.mark).toBe("failed");
  const ready = startView(
    facts({
      ai: "connected",
      github: "connected",
      content: { state: "ready" },
    }),
    cs,
  );
  expect(ready?.done).toBe(3);
  expect(ready?.intro).toBe("Prostředí je připravené.");
  expect(ready?.steps.map((step) => step.mark)).toEqual([
    "done",
    "done",
    "done",
  ]);
  // GitHub not read yet: it says it is checking, and offers nothing.
  expect(
    startView(facts({ ai: "connected", github: "unknown" }), cs)?.steps[1],
  ).toMatchObject({ mark: "later", status: "Ověřuji…" });
});

test("the content step's title names what lives here", () => {
  const title = (list: ContentList | null, preset = "local") =>
    startView(facts({ preset, list }), cs)?.steps[2]?.title;
  expect(title(listOf(organization))).toBe("Stáhnout Example Company");
  expect(title(listOf(personalspace), "hosted-personal")).toBe(
    "Připravit osobní prostor",
  );
  expect(title(listOf(organization, personalspace))).toBe(
    "Stáhnout Organizace a osobní prostor",
  );
  expect(title(null)).toBe("Obsah Prostředí");
  expect(
    startView(facts({ content: { state: "none" }, list: null }), en)?.steps[2],
  ).toMatchObject({
    mark: "done",
    status: "There is nothing to download here.",
  });
});

test("a Team Environment has no Začínáme; the count shows only while a basic is missing", () => {
  const team = "hosted-organization-team";
  expect(startView(facts({ preset: team }), cs)).toBeNull();
  expect(startCount(facts({ preset: team }))).toBeNull();
  expect(startCount(facts())).toBe("0/3");
  expect(startCount(facts({ ai: "connected" }))).toBe("1/3");
  expect(
    startCount(
      facts({
        ai: "connected",
        github: "connected",
        content: { state: "ready" },
      }),
    ),
  ).toBeNull();
  // Not known is not missing.
  expect(
    startCount(
      facts({
        ai: "unknown",
        github: "connected",
        content: { state: "ready" },
      }),
    ),
  ).toBeNull();
});

test("Poznejte moduly: the last optional row where the Environment carries an Organization, a button and no sentence, and it holds nothing up", () => {
  const rows = (organization: boolean, copy = cs) =>
    optionalRows(
      {
        preset: "hosted-organization-personal",
        composio: "missing",
        sshDevices: 0,
        bitwarden: true,
        organization,
      },
      copy,
    );
  expect(rows(true).at(-1)).toEqual({
    id: "modules",
    title: "Poznejte moduly",
    text: null,
    status: null,
    action: { label: "Přehrát video", to: "modules-video" },
  });
  expect(rows(true, en).at(-1)).toMatchObject({
    title: "Get to know modules",
    action: { label: "Play video" },
  });
  expect(rows(false).map((row) => row.id)).not.toContain("modules");
  // The rest stays as it was, in its order.
  expect(rows(true).slice(0, -1)).toEqual([...rows(false)]);
  // A work and an Automated Environment by their preset, before the
  // Organization is here too; a computer once it holds one; never a Personal
  // Environment, and nothing while the preset is not known.
  for (const [preset, organizations, carries] of [
    ["hosted-organization-personal", 0, true],
    ["hosted-organization-personal", 1, true],
    ["hosted-organization-steward", 0, true],
    ["local", 0, false],
    ["local", 1, true],
    ["hosted-personal", 0, false],
    ["hosted-personal", 1, false],
    [null, 1, false],
  ] as const)
    expect([
      preset,
      organizations,
      carriesOrganization(preset, organizations),
    ]).toEqual([preset, organizations, carries]);
});

test("Volitelné: Composio where Tools offer it, SSH and ChatGPT Desktop on a Remote Environment", () => {
  expect(
    optionalRows(
      {
        preset: "hosted-organization-personal",
        composio: "missing",
        sshDevices: 0,
        bitwarden: false,
      },
      cs,
    ),
  ).toEqual([
    {
      id: "composio",
      title: "Composio",
      text: "Pošta, kalendář a další aplikace pro agenty.",
      status: "Nepřipojeno",
      action: { label: "Připojit", to: "composio" },
    },
    {
      id: "ssh",
      title: "SSH z vlastního počítače",
      text: "Terminál a editor ve vašem počítači.",
      status: "Nenastaveno",
      action: { label: "Návod", to: "/settings/ssh" },
    },
    {
      id: "codex",
      title: "ChatGPT Desktop",
      text: "Pracujte s tímto Prostředím z ChatGPT Desktopu.",
      status: null,
      action: { label: "Návod", to: "/settings/ssh" },
    },
  ]);
  const connected = optionalRows(
    {
      preset: "hosted-personal",
      composio: "connected",
      sshDevices: 2,
      bitwarden: false,
    },
    cs,
  );
  expect(connected[0]).toMatchObject({ status: "Připojeno", action: null });
  expect(connected[1]?.status).toBe("Nastaveno");
  // This computer: Composio only; nothing where Composio is not offered.
  expect(
    optionalRows(
      {
        preset: "local",
        composio: "missing",
        sshDevices: null,
        bitwarden: false,
      },
      cs,
    ).map((row) => row.id),
  ).toEqual(["composio"]);
  expect(
    optionalRows(
      { preset: "local", composio: "none", sshDevices: null, bitwarden: false },
      cs,
    ),
  ).toEqual([]);
  // SSH not read: no state.
  expect(
    optionalRows(
      {
        preset: "hosted-personal",
        composio: "none",
        sshDevices: null,
        bitwarden: false,
      },
      cs,
    )[0]?.status,
  ).toBeNull();
  // Signed in to Composio, but not in the organization of the Organization's
  // name (the end-to-end test of 2026-10-19: Začínáme said "Připojeno" while
  // Apps → Integrace warned): not done, and its action opens Composio's
  // dialog at the step left (ui.ts).
  for (const [copy, status, label] of [
    [cs, "Nedokončeno", "Dokončit"],
    [en, "Not finished", "Finish"],
  ] as const)
    expect(
      optionalRows(
        {
          preset: "hosted-organization-personal",
          composio: "unfinished",
          sshDevices: 1,
          bitwarden: false,
        },
        copy,
      )[0],
    ).toMatchObject({
      id: "composio",
      status,
      action: { label, to: "composio" },
    });
  // Signed in while the organizations' reading has not answered: being
  // checked, with nothing to click, never "Připojeno" from the sign-in alone;
  // a reading that failed is said, and its action opens Composio's dialog,
  // which checks again (#1423).
  for (const [copy, checking, unknown, check] of [
    [cs, "Ověřuji…", "Nepodařilo se ověřit", "Zkontrolovat"],
    [en, "Checking…", "Could not be checked", "Check"],
  ] as const) {
    const row = (composio: "checking" | "unknown") =>
      optionalRows(
        {
          preset: "hosted-organization-personal",
          composio,
          sshDevices: 1,
          bitwarden: false,
        },
        copy,
      )[0];
    expect(row("checking")).toMatchObject({
      id: "composio",
      status: checking,
      action: null,
    });
    expect(row("unknown")).toMatchObject({
      id: "composio",
      status: unknown,
      action: { label: check, to: "composio" },
    });
  }
});

test("the content step waits for AI even with GitHub connected (Pablo's review of #436)", () => {
  expect(
    startView(facts({ ai: "missing", github: "connected" }), cs)?.steps[2]
      ?.mark,
  ).toBe("later");
  expect(
    startView(facts({ ai: "connected", github: "connected" }), cs)?.steps[2]
      ?.mark,
  ).toBe("now");
  // An AI that could not be checked does not hold it back.
  expect(
    startView(
      facts({ ai: "unknown", aiReading: null, github: "connected" }),
      cs,
    )?.steps[2]?.mark,
  ).toBe("now");
});

// "Správce hesel v Bitwardenu" (the wireframe's row of prototypes-lazurio 1eefc3d,
// F53's addendum of 2026-10-16, plan DEV-6665): exactly where Apps → Trezor
// (F53's addendum of 2026-10-18) gives the steps for Bitwarden in Codex
// Desktop and the person's browser, its "Návod" leads there, to their
// section. No state: the extension is on
// the person's computer, where the Environment cannot see it.
test("Volitelné: Správce hesel v Bitwardenu where the Environment has a vault whose page gives the steps, leading to them", () => {
  const remote = {
    preset: "hosted-organization-personal",
    composio: "none",
    sshDevices: 0,
    bitwarden: true,
  } as const;
  expect(optionalRows(remote, cs)).toEqual([
    {
      id: "ssh",
      title: "SSH z vlastního počítače",
      text: "Terminál a editor ve vašem počítači.",
      status: "Nenastaveno",
      action: { label: "Návod", to: "/settings/ssh" },
    },
    {
      id: "bitwarden",
      title: "Správce hesel v Bitwardenu",
      text: "Hesla ze Správce hesel Prostředí i v ChatGPT Desktopu a ve vašem prohlížeči.",
      status: null,
      action: { label: "Návod", to: "/vault", part: "bitwarden" },
    },
    {
      id: "codex",
      title: "ChatGPT Desktop",
      text: "Pracujte s tímto Prostředím z ChatGPT Desktopu.",
      status: null,
      action: { label: "Návod", to: "/settings/ssh" },
    },
  ]);
  expect(optionalRows(remote, en)[1]).toEqual({
    id: "bitwarden",
    title: "Vault in Bitwarden",
    text: "Your Environment vault's passwords in ChatGPT Desktop and your browser too.",
    status: null,
    action: { label: "Guide", to: "/vault", part: "bitwarden" },
  });
  // Its "Návod" opens Trezor's page in the Apps column, not Settings.
  const to = optionalRows(remote, cs)[1]?.action?.to;
  expect(to === undefined ? null : pageRoute(to)).toEqual({ view: "vault" });
  // The row follows the vault as Apps → Trezor reads it (`GET
  // /api/vault`) and, for a Lazurio Vaultwarden, the person's membership
  // answer the page asks too (`offersBitwarden`): exactly where the page
  // gives the steps (Pablo's review of #465).
  const vault = "https://vaultwarden.example.lazurio.io";
  const facts = {
    vault,
    account:
      "vaultwarden-q2wd5oyrbkmfx3czjh7tapi4ul@workspace.example.lazurio.io",
    name: "Pracovní example",
    team: false,
    origin: "own",
  } as const;
  const connected: VaultStatus = {
    kind: "vault-status",
    state: "connected",
    ...facts,
    organizationId: "0b9e2f3a-5c1d-4e8f-9a7b-1c2d3e4f5a6b",
    collectionId: "6a5f4e3d-2c1b-4a9f-8e7d-6c5b4a3f2e1d",
    organization: facts.name,
    items: 2,
  };
  const page = (
    status: VaultStatus,
    environment: VaultPageModel["environment"],
  ): VaultPageModel => ({ status, setup: null, environment, name: null });
  const shown = (
    status: VaultStatus,
    environment: VaultPageModel["environment"],
    person: VaultPagePerson | null,
  ) =>
    optionalRows(
      {
        ...remote,
        preset:
          environment === "personal"
            ? "hosted-personal"
            : "hosted-organization-personal",
        bitwarden: offersBitwarden(page(status, environment), person),
      },
      cs,
    ).some((row) => row.id === "bitwarden");
  const member = { kind: "known", state: "member", signIn: false } as const;
  const steps = (
    status: VaultStatus,
    environment: VaultPageModel["environment"],
    person: VaultPagePerson | null,
  ) => bitwardenGuide(page(status, environment), person, cs) !== null;
  // A Lazurio Vaultwarden: once the answer is there, and only where it does
  // not say that only the agents use the vault; the page agrees each time.
  for (const [person, expected] of [
    [member, true],
    [{ kind: "known", state: "no-account", signIn: true }, true],
    [{ kind: "unknown", reason: "no-username" }, true],
    [{ kind: "unknown", reason: "failed" }, true],
    [{ kind: "unknown", reason: "sign-in-not-required" }, false],
    [{ kind: "unknown", reason: "not-managed" }, false],
  ] as const) {
    expect([person, shown(connected, "work", person)]).toEqual([
      person,
      expected,
    ]);
    expect(steps(connected, "work", person)).toBe(expected);
  }
  // Before the answer: not promised yet.
  expect(shown(connected, "work", null)).toBe(false);
  expect(
    shown(
      { kind: "vault-status", state: "not-allowed", ...facts },
      "work",
      member,
    ),
  ).toBe(true);
  // A personal Environment's own Bitwarden needs no answer.
  expect(
    shown(
      {
        kind: "vault-status",
        state: "creating",
        ...facts,
        vault: "https://vault.bitwarden.eu",
        name: "Osobní example",
        region: "eu",
      },
      "personal",
      null,
    ),
  ).toBe(true);
  expect(
    shown(
      { kind: "vault-status", state: "needs-connection" },
      "personal",
      null,
    ),
  ).toBe(false);
  expect(
    shown(
      { kind: "vault-status", state: "unsupported", reason: "no-vault" },
      null,
      null,
    ),
  ).toBe(false);
  // This computer has no vault, so neither the row.
  expect(
    optionalRows(
      { preset: "local", composio: "none", sshDevices: null, bitwarden: false },
      cs,
    ),
  ).toEqual([]);
});

// #515 and #516 (F19's addendum of 2026-10-19): GitHub signed in while SSH
// does not work here is connected badly. The step says so and offers one
// action that finishes it; the content waits for it. A sign-in this page
// holds (its window closed while it ran, or open) shows as running, and
// "Otevřít" shows it again.
test("GitHub connected badly: the step says it does not work and offers to connect again, in both languages", () => {
  const broken = startView(
    facts({ ai: "connected", github: "incomplete", githubLogin: "octocat" }),
    cs,
  );
  expect(broken?.steps[1]).toEqual({
    basic: "github",
    mark: "failed",
    title: "GitHub",
    status: "Připojení nefunguje.",
  });
  expect(broken?.github).toEqual({ enabled: true, kind: "reconnect" });
  expect(broken?.done).toBe(1);
  // Its turn comes after GitHub: the content is not offered.
  expect(broken?.steps[2]?.mark).toBe("later");
  expect(
    startView(facts({ ai: "connected", github: "incomplete" }), en)?.steps[1]
      ?.status,
  ).toBe("The connection does not work.");
  expect(cs.startGithubReconnect).toBe("Připojit znovu");
  expect(en.startGithubReconnect).toBe("Connect again");
  // Before AI it waits for its turn, as a missing GitHub does.
  const early = startView(facts({ github: "incomplete" }), cs);
  expect(early?.steps[1]).toMatchObject({
    mark: "later",
    status: "Připojení nefunguje.",
  });
  expect(early?.github).toEqual({ enabled: false, kind: "reconnect" });
  expect(startCount(facts({ ai: "connected", github: "incomplete" }))).toBe(
    "1/3",
  );
});

// GitHub refusing a key the account lists (its Git operations in an
// incident): nothing here is broken, so the step neither says "Připojení
// nefunguje" nor offers to connect again, and says GitHub refuses it now.
test("GitHub refusing a linked key: the step says GitHub refuses it now, not that the connection does not work, in both languages", () => {
  const refused = startView(
    facts({ ai: "connected", github: "unknown", githubRefused: true }),
    cs,
  );
  expect(refused?.steps[1]).toEqual({
    basic: "github",
    mark: "later",
    title: "GitHub",
    status: cs.startGithubRefused,
  });
  expect(cs.startGithubRefused).toContain("GitHub teď připojení odmítá");
  expect(refused?.github).toBeNull();
  expect(
    startView(
      facts({ ai: "connected", github: "unknown", githubRefused: true }),
      en,
    )?.steps[1]?.status,
  ).toBe(en.startGithubRefused);
  // Without the refusal, an unknown GitHub is still being checked.
  expect(
    startView(facts({ ai: "connected", github: "unknown" }), cs)?.steps[1]
      ?.status,
  ).toBe(cs.startChecking);
});

test("the Automated Environment has the Začínáme of a work Environment: AI, then the persona's GitHub, then its Organization, and the count (F27's addendum of 2026-10-30)", () => {
  const automated = (overrides: Partial<StartFacts> = {}) =>
    facts({ preset: "hosted-organization-steward", ...overrides });
  const view = startView(automated(), cs);
  expect(view?.intro).toBe("Hotovo 0 ze 3 kroků.");
  expect(view?.steps.map((step) => [step.basic, step.mark])).toEqual([
    ["ai", "now"],
    ["github", "later"],
    ["content", "later"],
  ]);
  // Its GitHub step says whose account belongs here, in both languages.
  expect(view?.steps[1]).toEqual({
    basic: "github",
    mark: "later",
    title: "GitHub",
    status: "Nepřipojeno. Sem patří účet Henryho Organizace, ne váš.",
  });
  expect(startView(automated(), en)?.steps[1]?.status).toBe(
    "Not connected. The account of the Organization's Henry belongs here, not yours.",
  );
  expect(startCount(automated())).toBe("0/3");
  // Direct official sign-in on an Automated Environment: done with manual sign-out.
  const signedIn = automated({
    ai: "connected",
    aiReading: {
      state: "connected",
      providers: [
        { provider: "codex", state: "signed-in", account: "henry@example.com" },
      ],
    },
  });
  expect(startView(signedIn, cs)?.steps[0]).toMatchObject({
    basic: "ai",
    mark: "done",
    status: null,
  });
  expect(startView(signedIn, cs)?.ai).toMatchObject({
    rows: [
      {
        provider: "codex",
        label: cs.startAiSignOut,
        action: "sign-out",
        status: "Připojeno: henry@example.com",
      },
    ],
  });
  expect(startView(signedIn, cs)?.github).toEqual({ enabled: true });
  expect(startCount(signedIn)).toBe("1/3");
  // Without an active AI account, the person connects an AI as on a work Environment.
  expect(startView(automated(), cs)?.ai).toMatchObject({ kind: "choose" });
  // The persona's account connected: the content's turn.
  const connected = startView(
    {
      ...signedIn,
      github: "connected",
      githubLogin: "example-persona",
    },
    cs,
  );
  expect(connected?.steps[1]).toMatchObject({
    mark: "done",
    status: "Připojeno jako @example-persona",
  });
  expect(connected?.steps[2]?.mark).toBe("now");
  expect(startCount({ ...signedIn, github: "connected" })).toBe("2/3");
  expect(
    startCount({
      ...signedIn,
      github: "connected",
      content: { state: "ready" },
    }),
  ).toBeNull();
  expect(
    startView(
      { ...signedIn, github: "connected", content: { state: "ready" } },
      cs,
    )?.intro,
  ).toBe("Prostředí je připravené.");
});

test("the responsible user's own account on the Automated Environment: not done, said plainly, and Přepnout účet once AI is there", () => {
  const own = (overrides: Partial<StartFacts> = {}) =>
    facts({
      preset: "hosted-organization-steward",
      ai: "connected",
      aiReading: {
        state: "connected",
        providers: [{ provider: "codex", state: "signed-in" }],
      },
      github: "own-account",
      githubLogin: "example",
      ...overrides,
    });
  const view = startView(own(), cs);
  expect(view?.steps[1]).toEqual({
    basic: "github",
    mark: "failed",
    title: "GitHub",
    status:
      "Je přihlášený váš vlastní účet @example. Sem patří účet Henryho Organizace.",
  });
  expect(view?.github).toEqual({ enabled: true, kind: "switch" });
  expect(view?.done).toBe(1);
  // Its content waits for the persona's account.
  expect(view?.steps[2]?.mark).toBe("later");
  expect(startCount(own())).toBe("1/3");
  expect(startView(own(), en)?.steps[1]?.status).toBe(
    "Your own account @example is signed in. The account of the Organization's Henry belongs here.",
  );
  expect(startView(own({ githubLogin: null }), cs)?.steps[1]?.status).toBe(
    "Je přihlášený váš vlastní účet. Sem patří účet Henryho Organizace.",
  );
  expect(cs.startGithubSwitch).toBe("Přepnout účet");
  expect(en.startGithubSwitch).toBe("Switch account");
  // Before AI it waits for its turn, as every GitHub action does.
  const early = startView(
    own({
      ai: "missing",
      aiReading: { state: "missing", providers: available },
    }),
    cs,
  );
  expect(early?.steps[1]?.mark).toBe("later");
  expect(early?.github).toEqual({ enabled: false, kind: "switch" });
});

test("a GitHub sign-in that runs shows as running, its window closed or not, and opens again", () => {
  for (const github of ["missing", "incomplete"] as const) {
    const waiting = startView(
      facts({ ai: "connected", github, githubFlow: "waiting" }),
      cs,
    );
    expect(waiting?.steps[1]).toEqual({
      basic: "github",
      mark: "now",
      title: "GitHub",
      status: "Čeká na vaše potvrzení.",
    });
    expect(waiting?.github).toEqual({ enabled: true, kind: "open" });
    const finishing = startView(
      facts({ ai: "connected", github, githubFlow: "finishing" }),
      cs,
    );
    expect(finishing?.steps[1]?.status).toBe("Dokončuje se připojení…");
    expect(finishing?.github).toEqual({ enabled: true, kind: "open" });
    // Nothing done yet: it is not counted, and the content waits.
    expect(finishing?.done).toBe(1);
    expect(finishing?.steps[2]?.mark).toBe("later");
  }
  expect(
    startView(
      facts({ ai: "connected", github: "missing", githubFlow: "finishing" }),
      en,
    )?.steps[1]?.status,
  ).toBe("Finishing the connection…");
  expect(
    startView(
      facts({ ai: "connected", github: "missing", githubFlow: "waiting" }),
      en,
    )?.steps[1]?.status,
  ).toBe("Waiting for your confirmation.");
});

test("a CLI that is not installed: its sign-in is not offered, and a click that finds it missing says so instead of a failure to retry", () => {
  const view = (overrides: Partial<StartFacts>, copy = cs) =>
    startView(facts(overrides), copy);
  const reading = (claude: "not-installed" | "signed-out") => ({
    state: "missing" as const,
    providers: [
      { provider: "codex" as const, state: "signed-out" as const },
      { provider: "claude" as const, state: claude },
    ],
  });
  // Codex here, Claude Code not installed: only ChatGPT, with its code.
  expect(view({ aiReading: reading("not-installed") })?.ai).toMatchObject({
    rows: [
      { codeHint: byCodeHint },
      { label: null, status: expect.stringContaining("Claude") },
    ],
  });
  expect(view({ aiReading: reading("signed-out") })?.ai).toMatchObject({
    rows: [{ codeHint: byCodeHint }, { label: cs.startAiSignInClaude }],
  });
  // No broken sign-in when neither CLI is installed.
  expect(
    view({
      aiReading: {
        state: "missing",
        providers: [
          { provider: "codex", state: "not-installed" },
          { provider: "claude", state: "not-installed" },
        ],
      },
    })?.ai,
  ).toMatchObject({ rows: [{ label: null }, { label: null }] });
  // The click found Claude missing before the reading said so: the step
  // names it, offers ChatGPT and never "Zkusit znovu".
  for (const [copy, status] of [
    [
      cs,
      "Claude zatím není nainstalovaný v tomto Prostředí, proto se tu přihlásit nedá.",
    ],
    [
      en,
      "Claude is not installed in this Environment yet, so it cannot sign in here.",
    ],
  ] as const) {
    const failed = view(
      {
        aiReading: reading("signed-out"),
        aiSignIn: { kind: "failed", tool: "claude", reason: "not-installed" },
      },
      copy,
    );
    expect(failed?.steps[0]).toMatchObject({ mark: "failed", status });
    expect(failed?.ai).toMatchObject({
      rows: [{ codeHint: copy.startAiByCodeSetting }, { label: null }],
    });
  }
  // Connected with ChatGPT: the line under the account, no retry.
  const connected = view({
    ai: "connected",
    aiReading: {
      state: "connected",
      providers: [
        { provider: "codex", state: "signed-in", method: "chatgpt" },
        { provider: "claude", state: "not-installed" },
      ],
    },
    aiSignIn: { kind: "failed", tool: "claude", reason: "not-installed" },
  });
  expect(connected?.steps[0]?.warning).toBe(
    "Claude zatím není nainstalovaný v tomto Prostředí, proto se tu přihlásit nedá.",
  );
  expect(connected?.ai).toMatchObject({
    rows: [{ label: cs.startAiSignOut, action: "sign-out" }, { label: null }],
  });
  // Installed afterwards and "Zkontrolovat znovu": the fresh reading settles
  // the failure (aiSignInAfterReading), and the step offers both again,
  // nothing said, as for any Environment with both CLIs.
  const settled = aiSignInAfterReading(
    { kind: "failed", tool: "claude", reason: "not-installed" },
    reading("signed-out"),
  );
  const again = view({ aiReading: reading("signed-out"), aiSignIn: settled });
  expect(again?.steps[0]).toMatchObject({ mark: "now", status: null });
  expect(again?.ai).toMatchObject({
    rows: [{ codeHint: byCodeHint }, { label: cs.startAiSignInClaude }],
  });
});

for (const [locale, copy, hint] of [
  [
    "cs",
    cs,
    "Ve vlastním prohlížeči se přihlaste kódem ke stejnému účtu ChatGPT.",
  ],
  [
    "en",
    en,
    "Use a code in your own browser to sign in to the same ChatGPT account.",
  ],
] as const) {
  test(`stalled ChatGPT sign-in (${locale}): retry keeps both the account and security setting guidance`, () => {
    const failed = startView(
      facts({
        aiPlace: "panel",
        aiSignIn: { kind: "failed", tool: "codex", reason: "expired" },
      }),
      copy,
    );
    expect(failed?.ai).toMatchObject({
      rows: [
        {
          provider: "codex",
          label: copy.startAiRetry,
          codeHint: `${hint} ${copy.startAiByCodeSetting}`,
        },
        { provider: "claude" },
        { provider: "antigravity" },
      ],
    });
    expect(failed?.steps[0]?.mark).toBe("failed");
  });
}

test("the AI step offers a first task independently of local GitHub and Buddy", () => {
  for (const [copy, label] of [
    [cs, "Zadat první úkol v Chatu"],
    [en, "Start your first task in Chat"],
  ] as const) {
    for (const github of ["missing", "connected", "unknown"] as const) {
      const firstChat = "https://chat.example.org";
      const input = facts({ ai: "connected", github, firstChat });
      const view = startView(input, copy);
      expect(view?.steps[0]?.chat).toEqual({ label, href: firstChat });
      if (github === "missing") {
        expect(view?.done).toBe(1);
        expect(view?.steps.map((step) => step.mark)).toEqual([
          "done",
          "now",
          "later",
        ]);
      }
      const before = startView({ ...input, firstChat: null }, copy);
      expect(view?.done).toBe(before?.done);
      expect(view?.steps.slice(1)).toEqual(before?.steps.slice(1));
      expect(view?.github).toEqual(before?.github);
    }
  }
});

function assignedWork() {
  const sidebarChat = "https://chat.example.org";
  const entry = {
    launchpadOrigin: "https://apps.example.org",
    t3codeOrigin: sidebarChat,
    moduleOriginTemplate: "https://{module}.example.org",
  };
  const owner = {
    kind: "organization",
    organization: "example",
    team: null,
    assignment: { kind: "operator", githubLogin: "example", githubId: 1 },
  } as const;
  return {
    preset: "hosted-organization-personal",
    owner,
    entry,
    sidebarChat,
    ai: "connected",
    signIn: { kind: "idle" },
  } as const;
}

test("one usable provider offers a first task without replacing any provider action", () => {
  const work = assignedWork();
  const chat = work.sidebarChat;
  const apps = { chat: true, automate: false };
  for (const copy of [cs, en]) {
    const check = (providers: AiProviderReading[], ready: boolean) => {
      const ai = aiState(providers);
      const input = facts({
        ai,
        aiReading: { state: ai, providers },
        chat,
        firstChat: firstChatHref({ ...work, ai }),
      });
      const view = startView(input, copy);
      const expected = ready
        ? { label: copy.startFirstTask, href: chat }
        : undefined;
      expect(view?.steps[0]?.chat).toEqual(expected);
      expect(view?.done).toBe(ready ? 1 : 0);
      const withoutLink = startView({ ...input, firstChat: null }, copy);
      expect(view?.github).toEqual(withoutLink?.github);
      expect(view?.steps[2]?.mark).toBe("later");
      expect(view?.ai).toEqual(withoutLink?.ai);
      for (const step of ["gear", "github"] as const)
        expect(tourStop(step, input, apps, copy).chat).toEqual(expected);
      return view?.ai;
    };
    check(available, false);
    check([], false);
    for (const active of available) {
      const shown = check(
        available.map((row) =>
          row === active ? { ...row, state: "signed-in" } : row,
        ),
        true,
      );
      expect(shown).toMatchObject({
        rows: available.map((row) =>
          row === active
            ? row.provider === "antigravity"
              ? { provider: "antigravity", label: copy.startAiOpenChat, chat }
              : {
                  provider: row.provider,
                  label: copy.startAiSignOut,
                  action: "sign-out",
                }
            : row.provider === "antigravity"
              ? { provider: "antigravity", label: copy.startAiOpenChat, chat }
              : {
                  provider: row.provider,
                  label:
                    row.provider === "codex"
                      ? copy.startAiSignInChatgpt
                      : copy.startAiSignInClaude,
                },
        ),
      });
    }
    const restricted = available.map((row) => ({
      ...row,
      state: "restricted" as const,
    }));
    expect(check(restricted, false)).toMatchObject({
      rows: restricted.map(() => ({
        label: null,
        status: copy.startAiRestricted,
      })),
    });
  }
});

test("the first task needs an assigned Work Environment, working AI and the same Chat as the sidebar", () => {
  const input = assignedWork();
  const { owner, entry, sidebarChat } = input;
  expect(firstChatHref(input)).toBe(sidebarChat);
  // The shell document appends a slash to the recorded origin.
  expect(firstChatHref({ ...input, sidebarChat: `${sidebarChat}/` })).toBe(
    `${sidebarChat}/`,
  );
  expect(
    firstChatHref({ ...input, sidebarChat: `${sidebarChat}/?prompt=example` }),
  ).toBeNull();
  for (const ai of ["loading", "missing", "unknown"] as const)
    expect(firstChatHref({ ...input, ai })).toBeNull();
  for (const preset of [
    "local",
    "hosted-personal",
    "hosted-organization-team",
    "hosted-organization-steward",
  ])
    expect(firstChatHref({ ...input, preset })).toBeNull();
  expect(firstChatHref({ ...input, owner: undefined })).toBeNull();
  expect(
    firstChatHref({
      ...input,
      owner: { kind: "organization", organization: "example", team: null },
    }),
  ).toBeNull();
  for (const kind of ["team", "services", "automation"] as const)
    expect(
      firstChatHref({
        ...input,
        owner: { ...owner, assignment: { ...owner.assignment, kind } },
      }),
    ).toBeNull();
  expect(
    firstChatHref({ ...input, entry: { ...entry, audience: "public" } }),
  ).toBeNull();
  expect(firstChatHref({ ...input, entry: null })).toBeNull();
  for (const target of [null, "https://other.example.org"])
    expect(firstChatHref({ ...input, sidebarChat: target })).toBeNull();
  const after = (services: AiServices) =>
    firstChatHref({
      ...input,
      signIn: { kind: "signed-in", tool: "codex", services },
    });
  const t3 = { state: "refreshed", providers: [] } as const;
  expect(after({ t3, chat: { state: "managed" } })).toBe(sidebarChat);
  expect(after({ t3, chat: { state: "unavailable" } })).toBeNull();
  expect(after({ t3: { state: "failed", reason: "not-running" } })).toBeNull();
  expect(after({ t3: { state: "not-installed" } })).toBeNull();
});

test("a policy-restricted provider that is signed in keeps manual sign-out without blocking allowed providers; lock and unconfirmed logout messages render clearly", () => {
  const restrictedActive = startView(
    facts({
      ai: "missing",
      aiReading: {
        state: "missing",
        providers: [
          { provider: "codex", state: "signed-out" },
          {
            provider: "claude",
            state: "signed-in",
            account: "user@example.com",
            restricted: true,
          },
          { provider: "antigravity", state: "restricted" },
        ],
      },
    }),
    cs,
  );
  expect(restrictedActive?.steps[0]?.mark).toBe("now");
  expect(restrictedActive?.ai).toEqual({
    kind: "choose",
    rows: [
      {
        provider: "codex",
        name: "Codex (ChatGPT)",
        label: cs.startAiSignInChatgpt,
        status: null,
        codeHint: cs.startAiByCodeSetting,
        primary: true,
      },
      {
        provider: "claude",
        name: "Claude",
        label: cs.startAiSignOut,
        action: "sign-out",
        status: `Připojeno: user@example.com · ${cs.startAiRestricted}`,
      },
      {
        provider: "antigravity",
        name: "Antigravity",
        label: null,
        status: cs.startAiRestricted,
      },
    ],
  });

  const inProgress = startView(
    facts({
      aiSignIn: {
        kind: "failed",
        tool: "claude",
        reason: "sign-in-in-progress",
      },
    }),
    cs,
  );
  expect(inProgress?.steps[0]?.status).toBe(
    cs.startAiInProgress.replace("{name}", "Claude"),
  );

  const already = startView(
    facts({
      aiSignIn: {
        kind: "failed",
        tool: "codex",
        reason: "already-signed-in",
      },
    }),
    en,
  );
  expect(already?.steps[0]?.status).toBe(
    en.startAiAlreadySignedIn.replace("{name}", "ChatGPT"),
  );

  const unconfirmed = startView(
    facts({
      aiSignIn: {
        kind: "failed",
        tool: "codex",
        reason: "logout-unconfirmed",
      },
    }),
    en,
  );
  expect(unconfirmed?.steps[0]?.status).toBe(
    en.startAiLogoutUnconfirmed.replace("{name}", "ChatGPT"),
  );
});
