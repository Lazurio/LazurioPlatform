import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { PillStatus } from "../src/launchpad/update-pill";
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
} from "./fixtures/chat-browser";

// The update of Lazurio itself in Chat's Settings, in a real browser and
// never on a page of the Launchpad's own. The Launchpad's answers are stood
// in for, for nothing here may update this computer.

const running = "0.1.141";
const latest = "0.1.142";
const quiet: PillStatus = {
  kind: "update-pill",
  state: "idle",
  running,
  active: running,
  latest: running,
  target: null,
  notesUrl: "https://example.com/notes",
  checkedAt: "2026-12-29T09:30:00.000Z",
  stale: false,
  supervised: true,
  restartRequired: false,
  action: null,
  error: null,
  errorSource: null,
  stateInvalid: null,
};
const offer: PillStatus = {
  ...quiet,
  state: "available",
  latest,
  action: "update",
};

let it: ChatBrowser;
let status: PillStatus;
let clicks: unknown[];
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({ world: { composio: false } });
}, 120_000);
afterAll(async () => {
  await it?.close();
});
beforeEach(async () => {
  if (!chatBrowserRuns) return;
  status = offer;
  clicks = [];
  it.state.down = false;
  it.state.late = 0;
  const { answers } = it.state;
  answers.clear();
  answers.set("/api/update/status", async () => status);
  answers.set("/api/update/apply", async (request) => {
    clicks.push(await request.json());
    status = { ...offer, state: "downloading", target: latest, action: null };
    return { kind: "started", version: latest };
  });
});

const section =
  "[...document.querySelectorAll('section')].find((each) => each.querySelector('h2')?.innerText === 'Lazurio')";
const text = async () => String(await it.chat.frame(`${section}?.innerText`));
const reads = (part: string) =>
  settles(text, (shown) => String(shown).includes(part), 15_000);
const alerts = () =>
  it.chat.frame("document.querySelectorAll('[role=\"alert\"]').length");
/** What else the page asks the Launchpad for, beside the version. */
const others = [
  "/.lazurio/shell.json",
  "/api/buddy",
  "/api/content",
  "/api/profile",
].map((path) => `${new URL(launchpad).hostname}${path}`);
/** The person comes back to the window: everything shown is asked again. */
const comesBack = () =>
  it.chat.frame(
    "document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
  );
/** The Settings of a person who has done nothing with an update yet. */
const open = async () => {
  await it.chat.open(`${chat}/lazurio/settings?at=environment`);
  await says(it.chat.frame, "Podpora a obnova");
  await it.chat.frame("localStorage.removeItem('lazurio.apps.update')");
  await it.chat.open(`${chat}/lazurio/settings?at=environment`);
};

test.skipIf(!chatBrowserRuns)(
  "from the offer over the restart to done, which only the version that runs says",
  async () => {
    await open();
    await reads(`K dispozici je Lazurio ${latest}`);
    await reads(`Teď běží ${running}`);
    await press(it.chat.frame, "Aktualizovat", section);
    await reads("Stahuje se a ověřuje");
    expect(clicks).toEqual([{ version: latest }]);
    expect(await text()).not.toContain("Aktualizovat");
    const before = await alerts();

    // The Launchpad restarts and does not answer.
    status = { ...status, state: "activating", active: latest, target: null };
    await reads("Přepíná se na novou verzi");
    it.state.down = true;
    await comesBack();
    const until = Date.now() + 5_000;
    while (Date.now() < until) {
      expect(await alerts()).toBe(before);
      expect(await text()).toContain("Přepíná se na novou verzi");
      await Bun.sleep(200);
    }

    // It answers as the old version once more: that is not done.
    it.state.down = false;
    await Bun.sleep(3_500);
    expect(await text()).not.toContain("Aktualizováno");
    // Another Lazurio answers now, and all that is shown is read from it.
    const then = it.asked.length;
    status = { ...quiet, running: latest, active: latest, latest };
    await reads(`Aktualizováno na Lazurio ${latest}`);
    await settles(
      async () => others.filter((path) => !it.asked.includes(path, then)),
      (missing) => (missing as string[]).length === 0,
      5_000,
    );
    expect(await alerts()).toBe(before);
    await press(it.chat.frame, "Zavřít", section);
    await reads(`Lazurio ${latest}`);
    await reads("Je to nejnovější verze.");
    await reads("Naposledy zkontrolováno 29. 12. 2026");
    expect(oldPages(it.asked)).toEqual([]);
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "whichever question meets the restart first, no row says a failure, and all is read again after it",
  async () => {
    await open();
    await press(it.chat.frame, "Aktualizovat", section);
    await reads("Stahuje se a ověřuje");
    const before = await alerts();
    // Every alert that comes is kept in the page, however short it is.
    await it.chat.frame(`new MutationObserver((changes) => {
      for (const node of changes.flatMap((change) => [...change.addedNodes]))
        if (node instanceof Element && (node.matches("[role=alert]") || node.querySelector("[role=alert]")))
          document.body.dataset.said = (document.body.dataset.said ?? "") + node.innerText;
    }).observe(document.body, { childList: true, subtree: true })`);
    const said = () => it.chat.frame("document.body.dataset.said ?? null");

    // Everything fails at once, only the version's own question is left open:
    // it takes eight seconds to give up.
    it.state.answers.set("/api/update/status", () => new Promise(() => {}));
    it.state.down = "but-answers";
    await Bun.sleep(2_100);
    await comesBack();
    await Bun.sleep(10_000);
    expect(await said()).toBeNull();
    expect(await text()).toContain("Stahuje se a ověřuje");

    // The other way round after it: the version answers first, the rest only
    // later and slowly.
    status = { ...quiet, running: latest, active: latest, latest };
    it.state.answers.set("/api/update/status", async () => status);
    await reads(`Aktualizováno na Lazurio ${latest}`);
    await Bun.sleep(1_000);
    const then = it.asked.length;
    it.state.late = 4_000;
    it.state.down = false;
    await Bun.sleep(9_000);
    expect(await said()).toBeNull();
    expect(await alerts()).toBe(before);
    // Asked once, for a slow answer is not cut off by the next question.
    for (const path of others)
      expect(it.asked.slice(then).filter((each) => each === path)).toHaveLength(
        1,
      );
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "a row that keeps failing says so in its own time, though the update goes on and answers",
  async () => {
    await open();
    status = { ...offer, state: "downloading", target: latest, action: null };
    // The two minutes of `ReadingRow` pass in five seconds here. Nothing else
    // on the page waits as long.
    const { identifier } = (await it.chat.send(
      "Page.addScriptToEvaluateOnNewDocument",
      {
        source: `{ const later = setTimeout;
          window.setTimeout = (run, ms, ...more) => later(run, ms === 120_000 ? 5_000 : ms, ...more); }`,
      },
    )) as { identifier: string };
    const rows = {
      "/api/agent-entry": "Agenti v aplikacích kolegů",
      "/api/buddy": "Buddy",
    } as const;
    type Path = keyof typeof rows;
    const row = (path: Path) =>
      `[...document.querySelectorAll('[role="alert"]')].find((each) => each.innerText.startsWith("${rows[path]}"))`;
    const said = (path: Path) => it.chat.frame(`${row(path)} !== undefined`);
    const failed = new Map<Path, number>();
    const fails = (path: Path) =>
      it.state.answers.set(path, async () => {
        if (!failed.has(path)) failed.set(path, Date.now());
        return new Response(null, { status: 502 });
      });
    const isSaid = async (path: Path) => {
      await settles(
        () => said(path),
        (shown) => shown === true,
        15_000,
      );
      expect(Date.now() - (failed.get(path) ?? 0)).toBeGreaterThan(5_000);
    };
    try {
      // One that was never read, and one that was read before it failed.
      fails("/api/agent-entry");
      await it.chat.open(`${chat}/lazurio/settings?at=environment`);
      await reads("Stahuje se a ověřuje");
      const before = await alerts();
      await Bun.sleep(2_100);
      fails("/api/buddy");
      await comesBack();
      await isSaid("/api/agent-entry");
      await isSaid("/api/buddy");
      expect(await alerts()).toBe((before as number) + 2);

      // Said once: it stands still and waits for the person.
      const then = it.asked.length;
      const until = Date.now() + 4_000;
      while (Date.now() < until) {
        expect(await alerts()).toBe((before as number) + 2);
        expect(await text()).toContain("Stahuje se a ověřuje");
        await Bun.sleep(200);
      }
      expect(
        it.asked.slice(then).filter((path) => /agent-entry|buddy$/.test(path)),
      ).toEqual([]);

      // It is read again when they ask, or by itself once the update is over.
      it.state.answers.set("/api/agent-entry", async () => ({
        available: true,
        agentEntry: "on",
        page: "https://auth.example.test/environment",
      }));
      await press(it.chat.frame, "Zkusit znovu", row("/api/agent-entry"));
      await settles(
        () => said("/api/agent-entry"),
        (shown) => shown === false,
      );
      expect(await said("/api/buddy")).toBe(true);
      it.state.answers.delete("/api/buddy");
      status = { ...quiet, running: latest, active: latest, latest };
      await reads("Je to nejnovější verze.");
      await settles(alerts, (count) => count === before);
    } finally {
      await it.chat.send("Page.removeScriptToEvaluateOnNewDocument", {
        identifier,
      });
    }
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "a failure says its code and is tried again, a refused click too",
  async () => {
    status = {
      ...offer,
      action: "retry",
      error: {
        code: "network-unavailable",
        context: {},
      } as unknown as PillStatus["error"],
      errorSource: "update",
    };
    await open();
    await reads(`Aktualizace na Lazurio ${latest} se nepovedla`);
    await reads(`Lazurio ${running} běží dál.`);
    await reads("Kód: network-unavailable");
    await press(it.chat.frame, "Zkusit znovu", section);
    await reads("Stahuje se a ověřuje");
    expect(clicks).toEqual([{ version: latest }]);

    it.state.answers.set("/api/update/apply", async () =>
      Response.json({ kind: "error", code: "busy" }, { status: 409 }),
    );
    status = offer;
    await open();
    await press(it.chat.frame, "Aktualizovat", section);
    await reads("Kód: busy");
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "Later quiets the offer and keeps the update, and what cannot be updated here says so without a button",
  async () => {
    await open();
    await reads("Později");
    await press(it.chat.frame, "Později", section);
    await settles(text, (shown) => !String(shown).includes("Později"));
    await reads("Aktualizovat");
    expect(await text()).not.toContain("Teď běží");

    const without = async (part: string) => {
      await open();
      await reads(part);
      expect(await text()).not.toMatch(/Aktualizovat|Zkusit znovu/);
    };
    status = {
      ...offer,
      action: null,
      error: {
        code: "reinstall-required",
        context: {},
      } as unknown as PillStatus["error"],
      errorSource: "check",
    };
    await without("nainstalujte Lazurio znovu");
    status = { ...quiet, stateInvalid: "/state/file" };
    await without("Zkontrolujte /state/file.");
    status = {
      ...offer,
      state: "activating",
      active: latest,
      action: "restart",
      restartRequired: true,
    };
    await without("Aktualizaci dokončí restart Lazuria.");
    status = { ...quiet, stale: true };
    await without("Poslední ověřená kontrola před");
    it.state.answers.set("/api/update/status", async () =>
      Response.json({ error: "update-unavailable" }, { status: 503 }),
    );
    await without("se odsud neaktualizuje");
  },
  90_000,
);
