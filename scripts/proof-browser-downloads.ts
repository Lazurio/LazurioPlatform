import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { noHolds } from "../src/browser/contract/node";
import {
  browserSocketUrl,
  type CdpConnection,
  connectCdp,
} from "../src/browser/people/cdp";
import { accountDownloads } from "../src/browser/people/downloads";
import type { ServerMessage } from "../src/browser/people/protocol";
import {
  loopbackBrowser,
  startViewService,
} from "../src/browser/people/service";

// Proof for F39's addendum of 2026-12-01, run by hand on Linux with Chrome for
// Testing: `bun run scripts/proof-browser-downloads.ts` (`CHROME=<path>` picks
// the binary, else the newest one agent-browser installed). Nothing leaves
// loopback, and the Environment browser on port 9222 is never touched: a
// headless Chrome of its own (own profile and port) stands for it, with the
// same temporary home as the real view service and hub that drive it, so its
// own default folder is that home's ~/Downloads, where the downloads are kept;
// a WebSocket stands for a person's view. It shows, against a real Chrome:
// 1. the hub's folder: a download a viewed tab begins is moved into
//    ~/Downloads under its page's name and offered with its size and its Files
//    link (`/downloads/<name>`); the hidden folder is left empty;
// 2. the same name again gets ` (2)`, and nothing is overwritten;
// 3. a client that sets a folder of its own (as agent-browser `download`
//    does): the file is copied from there, left there, offered, and the next
//    download lands in the hub's folder again;
// 4. a client that set a folder and disconnected, after which Chrome saves
//    into its own ~/Downloads, the common folder: the file is offered where
//    it is, not copied, and the next download goes through the hub's folder;
// 5. a download the server breaks off is told as such;
// 6. a tab nobody views: the file is kept, and the viewer of another tab gets
//    nothing.

const chrome =
  process.env.CHROME ??
  (() => {
    const browsers = join(homedir(), ".agent-browser", "browsers");
    const found = existsSync(browsers)
      ? readdirSync(browsers)
          .filter((name) => name.startsWith("chrome-"))
          .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
      : [];
    const newest = found.at(-1);
    if (newest === undefined)
      throw new Error("No Chrome: set CHROME=<path to the binary>");
    return join(browsers, newest, "chrome");
  })();

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
}

const root = await realpath(await mkdtemp(join(tmpdir(), "proof-downloads-")));
const home = join(root, "home");
const agentFolder = join(root, "agent");
for (const folder of [home, agentFolder])
  await mkdir(folder, { recursive: true });
const downloads = join(home, "Downloads");
const origin = "https://browser.proof.example.lazurio.io";
const filesOrigin = "https://launchpad.proof.example.lazurio.io";

const site = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/file") {
    const name = url.searchParams.get("name") ?? "faktura.pdf";
    response.writeHead(200, {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="download.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
    response.end("%PDF-1.4 proof\n");
    return;
  }
  if (url.pathname === "/broken") {
    response.writeHead(200, {
      "content-type": "application/zip",
      "content-length": "100000",
      "content-disposition": 'attachment; filename="velky.zip"',
    });
    response.write("PK partial");
    setTimeout(() => response.destroy(), 300);
    return;
  }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end("<!doctype html><title>Proof</title><p>proof</p>");
});
await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
const page = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

const cdpPort = 9338;
const browser = spawn(
  chrome,
  [
    "--headless=new",
    `--user-data-dir=${join(root, "profile")}`,
    `--remote-debugging-port=${cdpPort}`,
    "--no-first-run",
    "about:blank",
  ],
  { stdio: "ignore", env: { ...process.env, HOME: home } },
);

/** What the hub logged, to read which downloads landed outside its folder. */
const hubLog: string[] = [];
const logHub = (line: string) => {
  hubLog.push(line);
  console.log(`  hub: ${line}`);
};
const service = startViewService({
  origin,
  port: 0,
  log: logHub,
  hub: {
    connect: loopbackBrowser(cdpPort),
    holds: async () => noHolds,
    downloads: accountDownloads(
      { home, platform: process.platform },
      async () => filesOrigin,
    ),
    uploadDirectory: join(root, "uploads"),
    screen: { width: 1280, height: 800 },
    log: logHub,
  },
});

const connections: CdpConnection[] = [];
try {
  for (let i = 0; i < 100 && !service.hub.ready; i++) await sleep(100);
  check("the view service reached the browser", service.hub.ready);
  const agent = await connectCdp(await browserSocketUrl(cdpPort));
  connections.push(agent);

  /** A tab on the proof's page, and its session for the clicks. */
  async function openTab() {
    const { targetId } = (await agent.send("Target.createTarget", {
      url: `${page}/`,
    })) as { targetId: string };
    const { sessionId } = (await agent.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    })) as { sessionId: string };
    await sleep(500);
    const fetch = (
      path: string,
      via: CdpConnection = agent,
      session = sessionId,
    ) =>
      via.send(
        "Runtime.evaluate",
        {
          expression: `(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(path)}; document.body.append(a); a.click(); })()`,
        },
        session,
      );
    return { targetId, sessionId, fetch };
  }

  /** A person's view of a tab: a socket as the gateway forwards it. */
  async function view(targetId: string) {
    const messages: ServerMessage[] = [];
    const socket = new WebSocket(
      `ws://127.0.0.1:${service.server.port}/t/${targetId}/live`,
      {
        headers: { Host: new URL(origin).host, Origin: origin },
      } as unknown as string[],
    );
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string")
        messages.push(JSON.parse(event.data) as ServerMessage);
    });
    await new Promise<void>((done, fail) => {
      socket.addEventListener("open", () => done());
      socket.addEventListener("error", () => fail(new Error("socket")));
    });
    const offers = () =>
      messages.filter(
        (m): m is Extract<ServerMessage, { t: "downloaded" }> =>
          m.t === "downloaded",
      );
    const failed = () => messages.filter((m) => m.t === "download-failed");
    const next = async (count: number) => {
      for (let i = 0; i < 60 && offers().length < count; i++) await sleep(100);
      return offers()[count - 1];
    };
    return { socket, offers, failed, next };
  }

  const viewed = await openTab();
  const person = await view(viewed.targetId);
  const kept = async () => (await readdir(downloads)).sort();

  // 1. The hub's folder.
  await viewed.fetch("/file?name=faktura 03/2026 – č.1.pdf");
  const first = await person.next(1);
  check(
    "1 offered under its page's name with size and Files link",
    first?.name === "faktura 03_2026 – č.1.pdf" &&
      first.size === 15 &&
      first.url ===
        `${filesOrigin}/downloads/${encodeURIComponent("faktura 03_2026 – č.1.pdf")}`,
    JSON.stringify(first),
  );
  check(
    "1 kept in ~/Downloads, hidden folder empty",
    (await kept()).includes("faktura 03_2026 – č.1.pdf") &&
      (await readdir(join(downloads, ".incoming"))).length === 0,
    (await kept()).join(", "),
  );

  // 2. The same name again.
  await viewed.fetch("/file?name=faktura 03/2026 – č.1.pdf");
  const second = await person.next(2);
  check(
    "2 the same name again gets (2)",
    second?.name === "faktura 03_2026 – č.1 (2).pdf",
    second?.name,
  );

  // 3. Another client's folder, as agent-browser `download` sets it.
  const other = await connectCdp(await browserSocketUrl(cdpPort));
  connections.push(other);
  await other.send("Browser.setDownloadBehavior", {
    behavior: "allowAndName",
    downloadPath: agentFolder,
    eventsEnabled: true,
  });
  await viewed.fetch("/file?name=export.csv");
  const third = await person.next(3);
  check(
    "3 a file from another client's folder is offered",
    third?.name === "export.csv",
    third?.name,
  );
  check(
    "3 and left where it was",
    (await readdir(agentFolder)).length === 1,
    (await readdir(agentFolder)).join(", "),
  );
  await sleep(300);
  await viewed.fetch("/file?name=po.pdf");
  await person.next(4);
  check(
    "3 the next download lands in the hub's folder again",
    (await readdir(agentFolder)).length === 1 &&
      (await kept()).includes("po.pdf"),
  );

  // 4. A client that set a folder and went away: Chrome's own ~/Downloads.
  const gone = await connectCdp(await browserSocketUrl(cdpPort));
  await gone.send("Browser.setDownloadBehavior", {
    behavior: "allowAndName",
    downloadPath: agentFolder,
    eventsEnabled: true,
  });
  gone.close();
  await sleep(500);
  await viewed.fetch("/file?name=vychozi.pdf");
  const fifth = await person.next(5);
  check(
    "4 after it disconnected: saved by Chrome into ~/Downloads, offered where it is, not copied",
    fifth?.name === "vychozi.pdf" &&
      (await kept()).includes("vychozi.pdf") &&
      !(await kept()).includes("vychozi (2).pdf"),
    `${fifth?.name}; ${(await kept()).join(", ")}`,
  );
  const outside = hubLog.filter((line) => line.includes("landed outside"));
  await sleep(300);
  await viewed.fetch("/file?name=znovu.pdf");
  await person.next(6);
  check(
    "4 the next download goes through the hub's folder again",
    (await kept()).includes("znovu.pdf") &&
      hubLog.filter((line) => line.includes("landed outside")).length ===
        outside.length,
  );

  // 5. A download the server breaks off.
  await viewed.fetch("/broken");
  for (let i = 0; i < 80 && person.failed().length === 0; i++) await sleep(100);
  check(
    "5 a broken-off download is told",
    JSON.stringify(person.failed()) ===
      JSON.stringify([{ t: "download-failed", name: "velky.zip" }]),
    JSON.stringify(person.failed()),
  );

  // 6. A tab nobody views.
  const unviewed = await openTab();
  const before = person.offers().length;
  await unviewed.fetch("/file?name=agent.pdf");
  for (let i = 0; i < 40 && !(await kept()).includes("agent.pdf"); i++)
    await sleep(100);
  await sleep(300);
  check(
    "6 a tab nobody views: kept, offered to nobody",
    (await kept()).includes("agent.pdf") && person.offers().length === before,
  );
  console.log(`\n~/Downloads: ${(await kept()).join(" | ")}`);
  person.socket.close();
} finally {
  for (const connection of connections) connection.close();
  await service.stop();
  site.close();
  browser.kill("SIGTERM");
  await sleep(500);
  await rm(root, { recursive: true, force: true });
}
console.log(
  failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`,
);
process.exit(failures === 0 ? 0 : 1);
