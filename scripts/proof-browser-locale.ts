// Proof for F39's addendum of 2026-12-04: the browser unit's own command, as this worktree
// renders it, with its environment file for each Folder language, run the way systemd would
// (`$$` unescaped, `%h` the home, the file's lines as the environment). Only three things differ
// from the Environment browser, so it never touches the shared one: a temporary home (the
// agent-browser Chrome linked into it), DevTools on port 9343 instead of 9222, and headless.
// Run: bun run scripts/proof-browser-locale.ts.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const worktree = join(import.meta.dir, "..");
const { renderBrowserUnit, browserLocaleText, browserLocaleFile } =
  await import(join(worktree, "src/browser/units.ts"));
const { browserSocketUrl, connectCdp } = await import(
  join(worktree, "src/browser/people/cdp.ts")
);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seen = "";
const server = createServer((request, response) => {
  seen = String(request.headers["accept-language"] ?? "(none)");
  response.writeHead(200, { "content-type": "text/html" });
  response.end("<p>lab</p>");
});
await new Promise<void>((r) => server.listen(18794, "127.0.0.1", r));

const unit: string = renderBrowserUnit();
const execLine =
  unit.split("\n").find((line) => line.startsWith("ExecStart=")) ?? "";
const quoted = execLine.slice("ExecStart=/bin/sh -c '".length, -1);

let failures = 0;
for (const locale of ["cs", "en"] as const) {
  const home = await mkdtemp(join(tmpdir(), "lab-unit-"));
  await mkdir(join(home, ".local/share/lazurio-browser"), { recursive: true });
  await symlink(
    join(homedir(), ".agent-browser"),
    join(home, ".agent-browser"),
  );
  const text: string = browserLocaleText(locale);
  await writeFile(join(home, browserLocaleFile), text);
  const fileEnv = Object.fromEntries(
    text
      .trim()
      .split("\n")
      .map((line) => [
        line.slice(0, line.indexOf("=")),
        line.slice(line.indexOf("=") + 1),
      ]),
  );
  const command = quoted
    .replaceAll("$$", "$")
    .replaceAll("%h", home)
    .replace(
      "--remote-debugging-port=9222",
      "--remote-debugging-port=9343 --headless=new",
    )
    .replace(" about:blank", " http://127.0.0.1:18794/");
  const child = spawn("/bin/sh", ["-c", command], {
    stdio: "ignore",
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, ...fileEnv },
    detached: true,
  });
  try {
    let url = "";
    for (let i = 0; i < 60 && url === ""; i++) {
      try {
        url = await browserSocketUrl(9343);
      } catch {
        await sleep(250);
      }
    }
    const cdp = await connectCdp(url);
    const { targetInfos } = (await cdp.send("Target.getTargets", {})) as {
      targetInfos: { targetId: string; type: string; url: string }[];
    };
    const page = targetInfos.find((target) => target.type === "page");
    const { sessionId } = (await cdp.send("Target.attachToTarget", {
      targetId: page?.targetId,
      flatten: true,
    })) as { sessionId: string };
    await cdp.send(
      "Page.navigate",
      { url: "http://127.0.0.1:18794/" },
      sessionId,
    );
    await sleep(1200);
    const { result } = (await cdp.send(
      "Runtime.evaluate",
      {
        expression:
          "JSON.stringify({language: navigator.language, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: Intl.DateTimeFormat().resolvedOptions().locale, date: new Date(Date.UTC(2026,11,4,12,0)).toLocaleString()})",
        returnByValue: true,
      },
      sessionId,
    )) as { result: { value: string } };
    const page2 = JSON.parse(result.value) as {
      language: string;
      zone: string;
      locale: string;
      date: string;
    };
    const want =
      locale === "cs"
        ? { language: "cs-CZ", zone: "Europe/Prague", accept: "cs-CZ" }
        : { language: "en-US", zone: "UTC", accept: "en-US" };
    const ok =
      page2.language === want.language &&
      page2.zone === want.zone &&
      seen.startsWith(want.accept);
    if (!ok) failures += 1;
    console.log(
      `${ok ? "ok  " : "FAIL"} ${locale}: navigator.language ${page2.language}, Intl ${page2.locale}, zone ${page2.zone}, date "${page2.date}", Accept-Language "${seen}"`,
    );
    cdp.close();
  } finally {
    if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
    await sleep(700);
    await rm(home, { recursive: true, force: true });
  }
}
server.close();
console.log(
  failures === 0 ? "all checks passed" : `${failures} check(s) failed`,
);
process.exit(failures === 0 ? 0 : 1);
