import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// The list of the Files page in a real browser: what stays, what is drawn
// anew and in what order, over the Launchpad's own markup, with the readings
// of a folder answered by the test (tests/fixtures/files-panel-page.ts).
// Skipped where no Chrome is installed; `LAZURIO_TEST_CHROME` names one.

const chrome: string | null = (() => {
  const named = process.env.LAZURIO_TEST_CHROME;
  if (named !== undefined && named !== "") return named;
  const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (process.platform === "darwin" && existsSync(mac)) return mac;
  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    const found = Bun.which(name);
    if (found !== null) return found;
  }
  return null;
})();

// A new page over the panel; then what a test does in it, step by step.
let visit: () => Promise<void>;
let run: (body: string) => Promise<unknown>;
let timeZone: (id: string) => Promise<unknown>;
let close = async () => {};

beforeAll(async () => {
  if (chrome === null) return;
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "files-panel-page.ts")],
    target: "browser",
    format: "esm",
  });
  if (!built.success) throw new Error("the page did not build");
  const script = await built.outputs[0]?.text();
  const markup = (
    await Bun.file(
      join(import.meta.dir, "..", "src", "launchpad", "index.html"),
    ).text()
  ).replace(/<script[^>]*src="\.\/ui\.ts"[^>]*><\/script>/, "");
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === "/page.js"
        ? new Response(script, {
            headers: { "content-type": "text/javascript" },
          })
        : new Response(markup, { headers: { "content-type": "text/html" } }),
  });
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "files-chrome-")),
  );
  const child = Bun.spawn(
    [
      chrome,
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const cdp = await connectCdp(await chromeDevToolsSocket(profile));
  close = async () => {
    cdp.close();
    child.kill();
    await child.exited;
    server.stop(true);
    await rm(profile, { recursive: true, force: true });
  };
  const { targetId } = (await cdp.send("Target.createTarget", {
    url: "about:blank",
  })) as { targetId: string };
  const { sessionId } = (await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string };
  await cdp.send("Page.enable", {}, sessionId);
  run = async (body) => {
    const { result, exceptionDetails } = await cdp.send(
      "Runtime.evaluate",
      {
        expression: `(async () => { ${body} })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
    );
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
    return (result as { value: unknown }).value;
  };
  visit = async () => {
    const loaded = Promise.withResolvers<void>();
    cdp.onEvent((event) => {
      if (
        event.sessionId === sessionId &&
        event.method === "Page.loadEventFired"
      )
        loaded.resolve();
    });
    const url = `http://127.0.0.1:${server.port}/files`;
    await cdp.send("Page.navigate", { url }, sessionId);
    await loaded.promise;
    await run(`await import("/page.js")`);
  };
  timeZone = (timezoneId) =>
    cdp.send("Emulation.setTimezoneOverride", { timezoneId }, sessionId);
}, 120_000);
afterAll(() => close());

const inBrowser = (name: string, body: () => Promise<void>) =>
  test.skipIf(chrome === null)(
    name,
    async () => {
      await visit();
      await body();
    },
    60_000,
  );

inBrowser(
  "an unchanged folder keeps its rows through Refresh, other pages and back",
  async () => {
    expect(
      await run(`
        await page.go("/files/a");
        await page.next().answer(page.entries(20));
        const before = page.rows();
        const link = before[7].querySelector("a.files-name");
        link.focus();
        getSelection().selectAllChildren(before[3].querySelector(".files-name"));
        let added = 0;
        new MutationObserver((records) => {
          for (const record of records) added += record.addedNodes.length;
        }).observe(document.querySelector("#files-body"), { childList: true, subtree: true });
        await page.refresh();
        await page.next().answer(page.entries(20));
        await page.go("/marketplace");
        await page.go("/settings/general");
        await page.go("/files/a");
        return {
          added,
          same: page.rows().every((row, index) => row === before[index]),
          selected: getSelection().toString(),
          reads: page.waiting(),
        };`),
    ).toEqual({
      added: 0,
      same: true,
      selected: "file 00003.txt",
      reads: 0,
    });
    // Refresh alone leaves the focus on its row too.
    expect(
      await run(`
        page.rows()[7].querySelector("a.files-name").focus();
        await page.refresh();
        await page.next().answer(page.entries(20));
        return document.activeElement.textContent;`),
    ).toBe("file 00007.txt");
  },
);

inBrowser(
  "a changed language or time zone draws the list anew, also when it changed on another page",
  async () => {
    await timeZone("UTC");
    const row = `page.rows()[0].querySelector(".files-meta").innerText.replace(/\\s+/g, " ")`;
    expect(
      await run(`
        await page.go("/files/a");
        await page.next().answer(page.entries(150));
        await page.painted();
        const seen = [${row}];
        page.speak("cs");
        seen.push(${row}, String(page.rows().length));
        await page.go("/marketplace");
        page.speak("en");
        // Nothing is drawn while nobody sees it.
        seen.push(page.rows()[0].querySelector(".files-size").textContent);
        await page.go("/files/a");
        seen.push(${row});
        return seen;`),
    ).toEqual([
      expect.stringContaining("1.5 kB"),
      expect.stringContaining("1,5 kB"),
      "150",
      "1,5\u00a0kB",
      expect.stringContaining("1.5 kB"),
    ]);
    expect(await run(`return ${row}`)).toContain("8:30");
    await timeZone("Asia/Tokyo");
    expect(
      await run(`
        await page.go("/marketplace");
        await page.go("/files/a");
        return ${row};`),
    ).toContain("5:30");
    await timeZone("");
  },
);

inBrowser(
  "a reading with changes touches only the rows that changed",
  async () => {
    expect(
      await run(`
        await page.go("/files/a");
        const first = page.entries(8);
        await page.next().answer(first);
        const before = new Map(page.rows().map((row, index) => [first[index].name, row]));
        const changed = [
          { name: "a folder", kind: "directory", size: null, modifiedAt: first[0].modifiedAt },
          ...first.slice(1, 3),
          { ...first[3], size: 2500 },
          { ...first[3], name: "file 00003 (2).txt" },
          first[4],
          { ...first[5], kind: "directory", size: null },
          first[7],
          first[6],
        ];
        await page.refresh();
        await page.next().answer(changed);
        return {
          names: page.names(),
          head: page.list().firstElementChild.classList.contains("files-head"),
          kept: page.rows().flatMap((row, index) =>
            row === before.get(changed[index].name) ? [changed[index].name] : []),
          size: page.rows()[3].querySelector(".files-size").textContent,
          buttons: page.rows()[6].querySelectorAll("a.button").length,
        };`),
    ).toEqual({
      names: [
        "a folder",
        "file 00001.txt",
        "file 00002.txt",
        "file 00003.txt",
        "file 00003 (2).txt",
        "file 00004.txt",
        "file 00005.txt",
        "file 00007.txt",
        "file 00006.txt",
      ],
      head: true,
      kept: [
        "file 00001.txt",
        "file 00002.txt",
        "file 00004.txt",
        "file 00007.txt",
        "file 00006.txt",
      ],
      size: "2.5\u00a0kB",
      buttons: 0,
    });
    // Emptied, filled again, and a reading that never came.
    expect(
      await run(`
        const seen = [];
        const body = () => document.querySelector("#files-body");
        await page.refresh();
        await page.next().answer([]);
        seen.push(body().querySelectorAll("li").length, body().children.length);
        await page.refresh();
        await page.next().answer(page.entries(2));
        seen.push(page.rows().length);
        await page.refresh();
        await page.next().drop();
        seen.push(page.rows().length, body().querySelectorAll(".callout").length,
          document.querySelector("#files-refresh").disabled);
        await page.refresh();
        await page.next().answer(page.entries(2));
        seen.push(page.rows().length, body().children.length);
        return seen;`),
    ).toEqual([0, 1, 2, 0, 1, false, 2, 1]);
  },
);

inBrowser(
  "a large folder shows its first rows, then the rest in order",
  async () => {
    expect(
      await run(`
        const all = page.entries(1000);
        await page.go("/files/big");
        await page.next().answer(all);
        const first = page.rows();
        await page.painted();
        const rows = page.rows();
        return {
          first: first.length,
          kept: first.every((row, index) => row === rows[index]),
          ordered: page.names().join() === all.map((entry) => entry.name).join(),
          onlyRows: [...page.list().children].every((child) => child.localName === "li"),
        };`),
    ).toEqual({ first: 100, kept: true, ordered: true, onlyRows: true });
  },
);

inBrowser(
  "the rest is given up when the folder or the page is left, and drawn on the way back",
  async () => {
    expect(
      await run(`
        const seen = {};
        await page.go("/files/big");
        await page.next().answer(page.entries(1000));
        await page.go("/files/other");
        await page.painted();
        seen.left = page.rows().length;
        await page.next().answer(page.entries(3, 5000));
        await page.painted();
        seen.other = page.names();
        await page.go("/files/big");
        await page.next().answer(page.entries(1000));
        await page.go("/marketplace");
        await page.painted();
        seen.away = page.rows().length;
        await page.go("/files/big");
        await page.painted();
        seen.back = page.names().join() === page.entries(1000).map((entry) => entry.name).join();
        return seen;`),
    ).toEqual({
      left: 0,
      other: ["file 05000.txt", "file 05001.txt", "file 05002.txt"],
      away: 100,
      back: true,
    });
  },
);

inBrowser(
  "a reading or a language that comes before the rest is drawn leaves one whole list",
  async () => {
    expect(
      await run(`
        const seen = [];
        const whole = async (all) => {
          await page.painted();
          seen.push(page.names().join() === all.map((entry) => entry.name).join());
        };
        await page.go("/files/big");
        await page.next().answer(page.entries(1000));
        await page.refresh();
        await page.next().answer(page.entries(1001));
        await whole(page.entries(1001));
        await page.go("/files/big2");
        await page.next().answer(page.entries(1000));
        page.speak("cs");
        await whole(page.entries(1000));
        await page.go("/files/big3");
        await page.next().answer(page.entries(1000));
        await page.go("/marketplace");
        await page.go("/files/big3");
        await page.go("/marketplace");
        await page.go("/files/big3");
        await whole(page.entries(1000));
        return seen;`),
    ).toEqual([true, true, true]);
  },
);

inBrowser(
  "moving fast between folders shows the last one, whichever answer comes late",
  async () => {
    expect(
      await run(`
        await page.go("/files/a");
        await page.go("/files/b");
        await page.go("/downloads");
        const [a, b, last] = [page.next(), page.next(), page.next()];
        await last.answer(page.entries(2, 700));
        await a.answer(page.entries(500));
        await b.drop();
        await page.painted();
        const names = page.names();
        // The same entries in another folder are still other links.
        void page.go("/files/c");
        await page.go("/marketplace");
        await page.next().answer(page.entries(2, 700));
        await page.go("/files/c");
        return { names, href: page.rows()[0].querySelector("a").getAttribute("href") };`),
    ).toEqual({
      names: ["file 00700.txt", "file 00701.txt"],
      href: "/files/c/file%2000700.txt",
    });
  },
);

inBrowser("a row that stayed follows how downloads work now", async () => {
  expect(
    await run(`
        await page.go("/files/a");
        await page.next().answer(page.entries(1));
        const link = page.rows()[0].querySelector("a.files-name");
        const seen = [];
        window.fetch = async () => { seen.push("fetched"); return new Response("", { status: 404 }); };
        addEventListener("click", (event) => { seen.push(event.defaultPrevented); event.preventDefault(); });
        link.click();
        page.plainLinks(false);
        link.click();
        return seen;`),
  ).toEqual([false, "fetched", true]);
});

inBrowser(
  "a folder is read after the first upload and after the last one, not after each",
  async () => {
    expect(
      await run(`
        await page.go("/files");
        await page.next().answer(page.entries(1));
        await page.choose(["a.txt", "b.txt", "c.txt", "d.txt"]);
        const read = [];
        for (const name of ["a.txt", "b.txt", "c.txt", "d.txt"]) {
          await page.store(name);
          read.push(page.waiting());
        }
        await page.next().answer(page.entries(2));
        const before = page.names().length;
        await page.next().answer(page.entries(5));
        return { read, before, after: page.names().length, waiting: page.waiting() };
      `),
    ).toEqual({ read: [1, 1, 1, 2], before: 1, after: 5, waiting: 0 });
  },
);

inBrowser(
  "a file stored just before the uploads after it fail is still read",
  async () => {
    expect(
      await run(`
        await page.go("/files");
        await page.next().answer(page.entries(1));
        await page.choose(["a.txt", "b.txt", "c.txt"]);
        await page.store("a.txt");
        await page.next().answer(page.entries(2));
        await page.store("b.txt");
        await page.sent("c.txt").end("error");
        const at = performance.now();
        while (page.waiting() === 0 && performance.now() - at < 10_000)
          await new Promise((done) => setTimeout(done, 50));
        await page.next().answer(page.entries(3));
        return page.names().length;
      `),
    ).toBe(3);
  },
);

inBrowser(
  "files stored while another page is open are there on the way back",
  async () => {
    expect(
      await run(`
        await page.go("/files");
        await page.next().answer(page.entries(1));
        await page.choose(["a.txt"]);
        await page.go("/");
        await page.store("a.txt");
        const away = page.waiting();
        await page.go("/files");
        await page.next().answer(page.entries(2));
        await page.go("/");
        await page.go("/files");
        return { away, names: page.names().length, waiting: page.waiting() };
      `),
    ).toEqual({ away: 0, names: 2, waiting: 0 });
  },
);

inBrowser(
  "small files go a few at a time, a large one alone, and equal names one after another",
  async () => {
    expect(
      await run(`
        await page.go("/files");
        await page.next().answer([]);
        const seen = [];
        const note = () => seen.push(page.sending().join(" "));
        await page.choose(["1", "2", "3", "2", "4", "5"]);
        note();
        await page.choose(["large"], 5 * 1024 * 1024);
        await page.choose(["6"]);
        await page.store("2");
        note();
        await page.store("2", "2 (2)");
        await page.store("1");
        await page.store("3");
        note();
        await page.store("4");
        await page.store("5");
        note();
        await page.store("large");
        note();
        await page.store("6");
        return { seen, uploads: page.uploads() };
      `),
    ).toEqual({
      seen: ["1 2 3 4", "1 3 4 2", "4 5", "large", "6"],
      uploads: [
        "1: Uploaded",
        "2: Uploaded",
        "3: Uploaded",
        "2: Uploaded as 2 (2)",
        "4: Uploaded",
        "5: Uploaded",
        "large: Uploaded",
        "6: Uploaded",
      ],
    });
  },
);

inBrowser(
  "one upload fails and one is cancelled: the others go on, and cancelling the rest ends them",
  async () => {
    expect(
      await run(`
        await page.go("/files");
        await page.next().answer([]);
        await page.choose(["1", "2", "3", "4", "5", "6", "7"]);
        const cancel = async (name) => {
          document.querySelector('button[aria-label*="' + name + '"]').click();
          await new Promise((done) => setTimeout(done));
        };
        await page.sent("1").answer(507, { error: "disk-full" });
        await page.sent("2").end("error");
        await cancel("3");
        await cancel("7");
        const sending = page.sending();
        for (const name of ["4", "5", "6"]) await cancel(name);
        return { sending, left: page.sending(), uploads: page.uploads(), read: page.waiting() };
      `),
    ).toEqual({
      sending: ["4", "5", "6"],
      left: [],
      uploads: [
        "1: Not enough free space in this Environment.",
        "2: The upload was interrupted. Try again.",
        "3: Cancelled",
        "4: Cancelled",
        "5: Cancelled",
        "6: Cancelled",
        "7: Cancelled",
      ],
      read: 0,
    });
  },
);
