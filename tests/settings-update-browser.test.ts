import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { PillStatus } from "../src/launchpad/update-pill";
import {
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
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
    // The person comes back to the window: everything is asked again.
    await it.chat.frame("window.dispatchEvent(new Event('focus'))");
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
    status = { ...quiet, running: latest, active: latest, latest };
    await reads(`Aktualizováno na Lazurio ${latest}`);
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
