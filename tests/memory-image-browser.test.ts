import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// The picture of the memory map as a real browser makes and saves it (plan
// LZD-0090, task 896; tests/fixtures/memory-panel-page.ts). The proof that it
// tells nothing about the memories: two memories of one shape whose titles,
// addresses and texts differ give the same file, byte for byte.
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
let close = async () => {};

beforeAll(async () => {
  if (chrome === null) return;
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "memory-panel-page.ts")],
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
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/page.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript" },
        });
      // The design system's colours, which the build links into the page.
      if (pathname === "/shell/vendor/lazurio/tokens.css")
        return new Response(
          Bun.file(join(import.meta.dir, "..", "src", pathname)),
        );
      return new Response(markup, { headers: { "content-type": "text/html" } });
    },
  });
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "memory-chrome-")),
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
    const url = `http://127.0.0.1:${server.port}/memory`;
    await cdp.send("Page.navigate", { url }, sessionId);
    await loaded.promise;
    await run(`await import("/page.js")`);
  };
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

type Saved = { name: string; bytes: number[] } | null;
const folders = ["people", "companies", "ideas", "notes"];
/** Twelve made-up memories, all linked to the first; `word` is in every
 * title, address and nowhere else. */
const memory = (word: string, links = 11, only?: string) => {
  const folder = (index: number) => only ?? folders[index % 4];
  return JSON.stringify({
    nodes: Array.from({ length: 12 }, (_, index) => ({
      id: `${folder(index)}/${word}-${index}`,
      title: `${word} ${"i".repeat(index)}`,
      type: "note",
    })),
    links: Array.from({ length: links }, (_, index) => ({
      source: `${folder(0)}/${word}-0`,
      target: `${folder(index + 1)}/${word}-${index + 1}`,
    })),
  });
};
const digest = (saved: Saved) =>
  new Bun.CryptoHasher("sha256")
    .update(new Uint8Array(saved?.bytes ?? []))
    .digest("hex");
const chunks = (bytes: readonly number[]) => {
  const png = Buffer.from(bytes);
  const types: string[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at))
    types.push(png.toString("latin1", at + 4, at + 8));
  return types;
};
const saveOf = async (word: string, before = "", folder?: string) =>
  (await run(`
    await page.show(${memory(word, 11, folder)});
    ${before}
    return page.save();
  `)) as Saved;

inBrowser(
  "memories of one shape save the same file, whatever they say",
  async () => {
    const one = await saveOf("Anna");
    // Each map is opened anew: one that changes under the viewer moves on
    // from where it stood.
    await visit();
    const two = await saveOf("Quarterly-secret-plan");
    expect(one?.bytes.length).toBeGreaterThan(1000);
    expect(digest(two)).toBe(digest(one));
    // Not because every picture is the same: another shape differs.
    await visit();
    const other = (await run(`
      await page.show(${memory("Anna", 5)});
      return page.save();
    `)) as Saved;
    expect(digest(other)).not.toBe(digest(one));
  },
);

inBrowser(
  "all it tells of a memory is the colour the map gives its group",
  async () => {
    const grouped = await saveOf("Anna");
    await visit();
    const plain = (await run(`
      document.querySelector("#memory-gear").click();
      for (let left = 3; left > 0; left -= 1)
        document.querySelector('[data-set="remove-0"]').click();
      await page.show(${memory("Anna")});
      return page.save();
    `)) as Saved;
    expect(digest(plain)).not.toBe(digest(grouped));
    // Without groups the folders do not show either.
    await visit();
    const elsewhere = await saveOf("Anna", "", "archive");
    expect(digest(elsewhere)).toBe(digest(plain));
  },
);

inBrowser(
  "the file is a plain picture: its size, its name and nothing beside it",
  async () => {
    const saved = await saveOf("Anna");
    const bytes = saved?.bytes ?? [];
    expect(saved?.name).toBe("brain-map.png");
    expect(new Set(chunks(bytes))).toEqual(new Set(["IHDR", "IDAT", "IEND"]));
    const png = Buffer.from(bytes);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2400, 1800]);
    expect(png.toString("latin1")).not.toContain("Anna");
  },
);

inBrowser(
  "neither the open memory with its label nor the zoom gets into it",
  async () => {
    const whole = await saveOf("Anna");
    const open = await saveOf(
      "Anna",
      `
        const find = document.querySelector("#memory-find");
        find.value = "Anna";
        find.dispatchEvent(new Event("input"));
        document.querySelector("#memory-find-list li").click();
        for (let index = 0; index < 5; index += 1)
          document.querySelector("#memory-zoom-in").click();
        await new Promise((done) => setTimeout(done, 200));
        if (document.querySelector("#memory-note").hidden)
          throw new Error("the memory is not open");
      `,
    );
    expect(digest(open)).toBe(digest(whole));
  },
);

inBrowser("saving asks the server for nothing and sends nothing", async () => {
  await saveOf("Anna");
  expect(await run("return page.asked;")).toEqual(["/api/memory?fresh=1"]);
});

inBrowser(
  "the button speaks the page's language, rests over an empty map and says when it fails",
  async () => {
    expect(
      await run(`
        await page.show(${memory("Anna")});
        const words = () => [page.button().title, page.button().ariaLabel];
        const english = words();
        page.speak("cs");
        const czech = words();
        const name = (await page.save()).name;
        HTMLCanvasElement.prototype.toBlob = (done) => done(null);
        await page.save();
        const failed = page.note();
        document.querySelector("#memory-gear").click();
        const search = document.querySelector('[data-set="search"]');
        search.value = "nothing-like-this";
        search.dispatchEvent(new Event("input"));
        return { english, czech, name, failed, rests: page.button().disabled };
      `),
    ).toEqual({
      english: ["Save a picture without text", "Save a picture without text"],
      czech: ["Uložit obrázek bez textů", "Uložit obrázek bez textů"],
      name: "mapa-brainu.png",
      failed: "Obrázek se nepodařilo uložit. Zkuste to znovu.",
      rests: true,
    });
  },
);
