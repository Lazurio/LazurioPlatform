import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  launchpad,
  oldPages,
  press,
  says,
  settles,
  type Tab,
  types,
} from "./fixtures/chat-browser";
import { codeOfPage, fakeAi, returnFromPage } from "./fixtures/fake-ai-clis";

// What a person sets up from Chat's Settings (F36's addendum of 2026-12-29):
// the AI and the consent to messages each in a tab of its own, Buddy's names
// and the content of the Environment right in the section; in a real browser
// and never on a page of the Launchpad's own.

let it: ChatBrowser;
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({ world: { composio: false }, ai: true });
  // GitHub and what lives here are nobody's on this computer.
  it.state.answers.set("/api/content", async () => ({
    allowed: true,
    items: [],
  }));
}, 120_000);
afterAll(async () => {
  await it?.close();
});

const settings = (at: string) =>
  it.chat.open(`${chat}/lazurio/settings?at=${at}`);
/** Presses it in Chat, in the row with this title; the tab it opened. */
const row = (title: string) =>
  `[...document.querySelectorAll('[data-slot="settings-row"]')].find((each) => each.querySelector("h3")?.innerText === ${JSON.stringify(title)})`;
const opens = async (title: string, name: string) => {
  await press(it.chat.frame, name, row(title));
  return it.opened();
};
const rowSays = (title: string, text: string) =>
  settles(
    () => it.chat.frame(`${row(title)}?.innerText`),
    (shown) => typeof shown === "string" && shown.includes(text),
  );
/** The service's page in the Environment browser, as the step shows it. */
const shownPage = async (tab: Tab) => {
  const view = await settles(
    () => tab.page("document.querySelector('iframe')?.src ?? null"),
    (src) => typeof src === "string",
  );
  return new URL(String(view)).searchParams.get("url") ?? "";
};
const neverAnOldPage = () => expect(oldPages(it.asked)).toEqual([]);

test.skipIf(!chatBrowserRuns)(
  "AI: ChatGPT is signed in in the Environment browser, and the section in Chat says so",
  async () => {
    await settings("start");
    await rowSays("AI", "Nedokončeno");
    const step = await opens("AI", "Dokončit");
    await press(step.page, "Přihlásit ChatGPT");
    expect(await returnFromPage(await shownPage(step))).toBe(200);
    await says(step.page, "Přihlášení k ChatGPT proběhlo");
    expect(await step.history()).toEqual([`${launchpad}/step/settings?at=ai`]);
    await rowSays("AI", "Hotovo");
    await step.close().catch(() => undefined);

    // The account can be changed, by a code read in one's own browser.
    const again = await opens("AI", "Změnit");
    await says(again.page, fakeAi.email);
    await press(again.page, "Přihlásit kódem");
    await says(again.page, fakeAi.deviceCode);
    await writeFile(join(it.world.home, "codex.approve"), "");
    await says(again.page, "Přihlášení k ChatGPT proběhlo");
    await again.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "AI: a sign-in that is cancelled or fails can start again, and Claude takes its code",
  async () => {
    await rm(join(it.world.home, ".codex"), { recursive: true, force: true });
    await it.chat.open(`${launchpad}/step/settings?at=ai`);
    await press(it.chat.page, "Přihlásit Claude");
    await shownPage(it.chat);
    await press(it.chat.page, "Zrušit");

    await writeFile(join(it.world.home, "claude.fail"), "");
    await press(it.chat.page, "Přihlásit Claude");
    await says(it.chat.page, "Přihlášení se nepovedlo");
    await rm(join(it.world.home, "claude.fail"));
    // Its page then ends on a code, for the CLI opened no browser itself.
    await writeFile(join(it.world.home, "claude.no-browser"), "");

    await press(it.chat.page, "Zkusit znovu");
    const page = await shownPage(it.chat);
    await types(it.chat, "Ukázala vám stránka kód?", "half");
    await press(it.chat.page, "Odeslat kód");
    await says(it.chat.page, "není celý kód");
    await types(it.chat, "Ukázala vám stránka kód?", codeOfPage(page));
    await press(it.chat.page, "Odeslat kód");
    await says(it.chat.page, "Přihlášení k Claude proběhlo");
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "messages without approval are allowed only on their step, which says what it does first",
  async () => {
    const title = "Schvalovat před odesláním";
    await settings("agents");
    await rowSays(title, "Zapnuto:");
    const off = await opens(title, "Změnit");
    await says(off.page, "Co se odešle, nejde vzít zpět.");
    // Opening it changes nothing.
    await rowSays(title, "Zapnuto:");
    await press(off.page, "Vypnout schvalování");
    await says(off.page, "Schvalování je vypnuté");
    await rowSays(title, "Vypnuto:");
    await off.close().catch(() => undefined);

    const on = await opens(title, "Změnit");
    await press(on.page, "Zapnout schvalování");
    await says(on.page, "Agenti čekají na vaše schválení");
    await rowSays(title, "Zapnuto:");
    await on.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "Buddy's names are given right in the section, which is his step done",
  async () => {
    let persona: Record<string, unknown> = {
      buddyName: "Buddy",
      address: "vy",
      user: { nominative: "Ada", accusative: "Adu", dative: "Adě" },
      confirmed: false,
      revision: "0".repeat(64),
      pending: false,
    };
    const { answers } = it.state;
    answers.set("/api/buddy", async () => ({
      kind: "buddy",
      state: "works",
      signIn: { state: "not-needed" },
      persona,
    }));
    answers.set("/api/buddy/persona", async (request) => {
      const { confirm, revision, ...names } = await request.json();
      expect(revision).toBe(persona.revision);
      persona = {
        ...persona,
        ...names,
        confirmed: confirm === true,
        revision: "1".repeat(64),
      };
      return { kind: "persona", persona, applied: { state: "applied" } };
    });
    await settings("start");
    await rowSays("Seznamte se s Buddym", "Nedokončeno");
    await press(it.chat.frame, "Dokončit", row("Seznamte se s Buddym"));
    await press(it.chat.frame, "Tyká vám");
    await press(it.chat.frame, "Uložit");
    await rowSays("Seznamte se s Buddym", "Hotovo");
    expect(persona).toMatchObject({ address: "ty", confirmed: true });

    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "the content waits for GitHub, starts by itself once it is there, and a stop goes to an agent and never starts again by itself",
  async () => {
    const { answers } = it.state;
    let job: Record<string, unknown> | null = null;
    /** Answers about the last preparation that are lost from now on. */
    let lost = 0;
    const signedOut = { state: "signed-out" };
    const signedIn = {
      state: "signed-in",
      account: "ada",
      ssh: { state: "linked" },
    };
    let github: Record<string, unknown> = signedOut;
    let starts = 0;
    const item = { kind: "organization", login: "example" };
    answers.set("/api/ai", async () => ({
      kind: "ai",
      state: "connected",
      providers: [{ provider: "codex", state: "signed-in" }],
    }));
    answers.set("/api/content", async () => ({
      allowed: true,
      items: [{ ...item, name: "Example", state: "absent" }],
    }));
    answers.set("/api/content/jobs/latest", async () => {
      if (lost > 0) {
        lost -= 1;
        return new Response(null, { status: 503 });
      }
      return job ?? new Response(null, { status: 404 });
    });
    answers.set("/api/content/install", async () => {
      starts += 1;
      job = { id: "1", state: "running", steps: [] };
      return { job: "1" };
    });
    const content = "Organizace Example";
    /** As when a step page says that it changed something. */
    const changed = () =>
      it.chat.frame(
        `window.dispatchEvent(new StorageEvent("storage", { key: "lazurio:changed" }))`,
      );
    await settings("start");
    await rowSays("AI", "Hotovo");
    const revision = await it.chat.frame(
      `fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .then((answer) => answer.json()).then(({ revision }) => revision)`,
    );
    answers.set("/api/tools/status", async () => ({
      kind: "tools-status",
      revision,
      locale: "cs",
      sharedEnvironment: false,
      hosted: true,
      mcpPrompt: "x",
      tools: [
        {
          name: "gh",
          command: "gh",
          tier: "required",
          setup: "launchpad",
          enabled: true,
          offered: true,
          installed: true,
          purpose: "GitHub",
          usage: "gh",
          source: "https://example.com",
          prompt: "x",
          signIn: github,
        },
      ],
    }));
    await settings("start");
    await rowSays("GitHub", "Nedokončeno");
    await rowSays(content, "Spustí se samo po připojení GitHubu.");
    expect(starts).toBe(0);
    github = signedIn;
    await settings("start");
    await rowSays("GitHub", "Hotovo");
    // There already when the section was opened: nothing starts by itself.
    await rowSays(content, "Stáhnout");
    expect(starts).toBe(0);
    github = signedOut;
    await settings("start");
    await rowSays("GitHub", "Nedokončeno");
    github = signedIn;
    await changed();
    await rowSays(content, "Na řadě");
    expect(starts).toBe(1);

    // One answer lost on the way does not end the progress.
    lost = 1;
    await settles(
      async () => lost,
      (left) => left === 0,
    );
    job = {
      id: "1",
      state: "failed",
      steps: [],
      failure: { item, key: "root", code: "x", detail: "exit 128" },
    };
    await rowSays(content, "Zastavilo se");
    await it.chat.page(
      "document.querySelector('lazurio-screen').setAttribute('compose', '')",
    );
    await press(it.chat.frame, "Vyřešit v Chatu");
    await settles(
      () => it.chat.page("JSON.stringify(heard)"),
      (heard) => typeof heard === "string" && heard.includes("exit 128"),
    );

    // While the stop cannot be read, it is not known what is missing here,
    // and GitHub that comes meanwhile starts nothing.
    lost = Number.POSITIVE_INFINITY;
    github = signedOut;
    await changed();
    await rowSays("GitHub", "Nedokončeno");
    await rowSays("Obsah", "Nepodařilo se ověřit");
    github = signedIn;
    await changed();
    await rowSays("GitHub", "Hotovo");
    await rowSays("Obsah", "Nepodařilo se ověřit");
    lost = 0;
    await changed();
    await rowSays(content, "Zastavilo se");
    expect(starts).toBe(1);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "a state that could not be read is said as such, and an unknown step leads nowhere",
  async () => {
    it.state.answers.set("/api/ai", async () => ({ kind: "other" }));
    await settings("start");
    await rowSays("AI", "Nepodařilo se ověřit");
    it.state.answers.delete("/api/ai");
    await it.chat.open(`${launchpad}/step/settings?at=other`);
    await says(it.chat.page, "Tato adresa nevede k žádnému kroku.");
    neverAnOldPage();
  },
  60_000,
);
