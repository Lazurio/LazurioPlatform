import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { browserSocketUrl } from "../../src/browser/people/cdp";

/**
 * The DevTools socket of a Chrome a test started with
 * `--remote-debugging-port=0 --user-data-dir=<profile>`, once Chrome answers
 * on it (issue #1545).
 *
 * Chrome writes `DevToolsActivePort` when its port is bound, not when it
 * serves `/json/version`: a cold Chrome on a Linux runner that runs four test
 * files at once (#1065's shards) can take longer than `browserSocketUrl`'s
 * 3 s to answer after that, and the file may be read before its first line
 * is whole. So the file is read and Chrome asked again until both succeed,
 * within one deadline for the whole start: 45 s, the time a cold Chrome was
 * seen to need to write its port at all.
 */
export async function chromeDevToolsSocket(
  profile: string,
  withinMs = 45_000,
): Promise<string> {
  const portFile = join(profile, "DevToolsActivePort");
  const started = Date.now();
  let last: unknown = new Error("no DevToolsActivePort yet");
  for (;;) {
    const port = Number(
      (await readFile(portFile, "utf8").catch(() => "")).split("\n")[0],
    );
    if (Number.isInteger(port) && port > 0 && port < 65536) {
      try {
        return await browserSocketUrl(port);
      } catch (error) {
        last = error;
      }
    }
    if (Date.now() - started > withinMs)
      throw new Error(`Chrome did not start: ${String(last)}`);
    await Bun.sleep(100);
  }
}
