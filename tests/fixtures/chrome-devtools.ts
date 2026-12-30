import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { browserSocketUrl } from "../../src/browser/people/cdp";

/** Honour an explicit path verbatim. Each suite decides what else it needs. */
export function testChrome(
  named = process.env.LAZURIO_TEST_CHROME ?? "",
  which = Bun.which,
): string | null {
  if (named !== "") return named;
  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    const found = which(name);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The DevTools socket of a Chrome a test started with
 * `--remote-debugging-port=0 --user-data-dir=<profile>`, once Chrome answers
 * on it (issue #1545).
 *
 * Chrome writes `DevToolsActivePort` when its port is bound, not when it
 * serves `/json/version`: a cold Chrome on a Linux runner that runs four test
 * files at once (#1065's shards) can take longer than `browserSocketUrl`'s
 * 3 s to answer after that. So the file is read and Chrome asked again until
 * both succeed, within one deadline for the whole start: 45 s, the time a
 * cold Chrome was seen to need to write its port at all. Each ask gets only
 * the time that is left.
 *
 * The file is `<port>\n/devtools/browser/<id>`. A read while Chrome writes it
 * can see part of the port (`2345` of `23456`), where another browser may
 * answer; so it is used only once both lines are there, and the answer counts
 * only when its socket is this Chrome's own path.
 */
export async function chromeDevToolsSocket(
  profile: string,
  withinMs = 45_000,
): Promise<string> {
  const portFile = join(profile, "DevToolsActivePort");
  const deadline = Date.now() + withinMs;
  let last: unknown = new Error("no DevToolsActivePort yet");
  for (;;) {
    const [line, path] = (
      await readFile(portFile, "utf8").catch(() => "")
    ).split("\n");
    const port = Number(line);
    if (
      path?.startsWith("/devtools/browser/") &&
      /^[1-9][0-9]{0,4}$/.test(line ?? "") &&
      port < 65536
    ) {
      try {
        const left = Math.max(1, deadline - Date.now());
        const url = await browserSocketUrl(port, ((input, init) =>
          fetch(input, {
            ...init,
            signal: AbortSignal.any([
              ...(init?.signal ? [init.signal] : []),
              AbortSignal.timeout(left),
            ]),
          })) as typeof fetch);
        if (new URL(url).pathname === path) return url;
        last = new Error(`port ${port} answered as another browser`);
      } catch (error) {
        last = error;
      }
    }
    if (Date.now() >= deadline)
      throw new Error(`Chrome did not start: ${String(last)}`);
    await Bun.sleep(Math.min(100, Math.max(0, deadline - Date.now())));
  }
}
