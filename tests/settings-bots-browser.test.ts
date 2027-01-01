import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { intakePaths } from "../src/intake/settings";
import type { BotsWatchReport } from "../src/intake/watch";
import {
  type BotsAnswer,
  botsAnswer,
  parseBotsAnswer,
} from "../src/launchpad/bots-view";
import {
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  says,
  settles,
} from "./fixtures/chat-browser";

// How Lazurio Bots stand in Chat's Settings: from the record of the watch, and
// in a real browser.

const since = Date.parse("2027-01-01T08:11:00Z");
const issue = "https://github.com/acme/root/issues/1";

test("only a watch that still looks says how Bots stand, and the page takes exactly its answer", () => {
  const report: BotsWatchReport = { version: 1, at: since, past: [] };
  const well = { ...report, answered: { at: since, ms: 5 } };
  const answers = [
    botsAnswer(null, since),
    botsAnswer({ ...report, mausbot: true }, since),
    botsAnswer(report, since + 4 * 60_000),
    botsAnswer(report, since),
    botsAnswer({ ...well, unsure: true }, since),
    botsAnswer(well, since + 60_000),
    botsAnswer({ ...report, fault: { kind: "work-waits", since } }, since),
    botsAnswer(
      { ...report, fault: { kind: "no-answer", since, issue } },
      since,
    ),
  ];
  expect(answers).toEqual([
    { watched: false },
    { watched: false },
    { watched: false },
    { watched: true, unsure: true, fault: null },
    { watched: true, unsure: true, fault: null },
    { watched: true, unsure: false, fault: null },
    {
      watched: true,
      unsure: false,
      fault: { kind: "work-waits", since, issue: null },
    },
    {
      watched: true,
      unsure: false,
      fault: { kind: "no-answer", since, issue },
    },
  ]);
  for (const answer of answers)
    expect(parseBotsAnswer(JSON.parse(JSON.stringify(answer)))).toEqual(answer);
  for (const wrong of [
    null,
    {},
    { watched: true, unsure: false },
    { watched: true, fault: null },
    {
      watched: true,
      unsure: false,
      fault: { kind: "other", since, issue: null },
    },
    {
      watched: true,
      unsure: false,
      fault: { kind: "no-answer", since: "x", issue: null },
    },
    {
      watched: true,
      unsure: false,
      fault: { kind: "no-answer", since, issue: "javascript:alert(1)" },
    },
  ])
    expect(parseBotsAnswer(wrong)).toBeNull();
});

let it: ChatBrowser;
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({ world: { composio: false } });
}, 120_000);
afterAll(async () => {
  await it?.close();
});
const shots = process.env.LAZURIO_TEST_SHOTS;

test.skipIf(!chatBrowserRuns)(
  "Settings say that Bots are well, that they do not answer, and nothing where nobody watches",
  async () => {
    const section =
      "[...document.querySelectorAll('section')].find((each) => each.querySelector('h2')?.innerText === 'Lazurio Bots')";
    const text = async () =>
      String(await it.chat.frame(`${section}?.innerText ?? ''`));
    const shows = async (answer: BotsAnswer, part: string) => {
      it.state.answers.set("/api/bots", async () => answer);
      await it.chat.open(`${chat}/lazurio/settings?at=environment`);
      await says(it.chat.frame, "Podpora a obnova");
      await settles(text, (shown) =>
        part === "" ? shown === "" : String(shown).includes(part),
      );
    };
    await shows({ watched: true, unsure: true, fault: null }, "Ověřuje se");
    await shows({ watched: true, unsure: false, fault: null }, "V pořádku");
    expect(await it.chat.frame(`${section}.querySelector('a')`)).toBeNull();
    await shows(
      {
        watched: true,
        unsure: false,
        fault: { kind: "work-waits", since, issue: null },
      },
      "Boti nezačínají zadanou práci",
    );
    expect(await text()).toContain("řekněte to tomu, kdo se o toto Prostředí");
    await shows(
      {
        watched: true,
        unsure: false,
        fault: { kind: "no-answer", since, issue },
      },
      "Boti neodpovídají",
    );
    expect(await text()).toMatch(/Od 1\. 1\. 2027.*Nová práce počká/);
    expect(await it.chat.frame(`${section}.querySelector('a').href`)).toBe(
      issue,
    );
    expect(
      await it.chat.frame(`${section}.querySelector('[role=alert]') !== null`),
    ).toBe(true);
    if (shots)
      for (const width of [390, 1280]) {
        await it.chat.send("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: width === 390,
        });
        await Bun.sleep(500);
        await it.chat.frame(`${section}.scrollIntoView({ block: "center" })`);
        const { data } = (await it.chat.send("Page.captureScreenshot", {})) as {
          data: string;
        };
        await Bun.write(
          join(mkdtempSync(join(tmpdir(), "bots-row-")), `${width}.png`),
          Buffer.from(data, "base64"),
        );
      }
    await shows({ watched: false }, "");

    // The Launchpad itself, from the record the watch leaves in this home.
    it.state.answers.delete("/api/bots");
    const open = async (part: string) => {
      await it.chat.open(`${chat}/lazurio/settings?at=environment`);
      await says(it.chat.frame, "Podpora a obnova");
      await settles(text, (shown) =>
        part === "" ? shown === "" : String(shown).includes(part),
      );
    };
    await open("");
    const { watch } = intakePaths({ HOME: it.world.home });
    const report = (at: number): BotsWatchReport => ({
      version: 1,
      at,
      past: [],
      fault: { kind: "no-answer", since: at - 5 * 60_000 },
    });
    mkdirSync(dirname(watch), { recursive: true });
    writeFileSync(watch, JSON.stringify(report(Date.now())));
    await open("Boti neodpovídají");
    writeFileSync(watch, JSON.stringify(report(Date.now() - 10 * 60_000)));
    await open("");
  },
  90_000,
);
