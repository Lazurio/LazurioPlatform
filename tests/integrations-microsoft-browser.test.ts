import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl, connectCdp } from "../src/browser/people/cdp";
import {
  clearMicrosoftSignIn,
  microsoftSignInOrigins,
} from "../src/browser/people/microsoft-sign-in";
import { forgetMicrosoftSignInOf } from "../src/launchpad/server";

// This release predates the shared Chrome fixture. Require both lines
// from this profile and the matching socket before sending any commands.
async function chromeDevToolsSocket(profile: string): Promise<string> {
  const deadline = Date.now() + 45_000;
  do {
    const [line, path] = (
      await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(
        () => "",
      )
    ).split("\n");
    if (
      path?.startsWith("/devtools/browser/") &&
      /^[1-9][0-9]{0,4}$/.test(line ?? "") &&
      Number(line) < 65536
    ) {
      const url = await browserSocketUrl(Number(line)).catch(() => null);
      if (url && new URL(url).pathname === path) return url;
    }
    await Bun.sleep(100);
  } while (Date.now() < deadline);
  throw new Error("The isolated Chrome did not start");
}

import { bindings } from "./fixtures/machine-bindings";

const chrome =
  process.env.LAZURIO_TEST_CHROME ||
  Bun.which("google-chrome") ||
  Bun.which("google-chrome-stable") ||
  Bun.which("chromium") ||
  Bun.which("chromium-browser") ||
  Bun.which("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");

// Real Chromium rejects Storage.clearDataForOrigin on the browser target.
// Even on a page it can leave domain cookies behind (#1653).
test.skipIf(!chrome)(
  "a company sign-in leaves no sign-in cookies in Chromium and keeps other apps signed in",
  async () => {
    if (!chrome) return;
    const profile = await mkdtemp(join(tmpdir(), "microsoft-cleanup-"));
    const child = Bun.spawn(
      [
        chrome,
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "--disable-background-networking",
        "--host-resolver-rules=MAP * ~NOTFOUND",
        "--disable-gpu",
        ...(process.platform === "linux" ? ["--no-sandbox"] : []),
        "about:blank",
      ],
      { stdout: "ignore", stderr: "ignore" },
    );
    try {
      const url = await chromeDevToolsSocket(profile);
      const observer = await connectCdp(url);
      try {
        const remove = [
          "login.microsoftonline.com",
          ".login.microsoftonline.com",
          ".microsoftonline.com",
          "microsoftonline.com",
          "device.login.microsoftonline.com",
          "loginex.microsoftonline.com",
          ".login.live.com",
          "login.live.com",
          ".login.microsoft.com",
          "login.microsoft.com",
          ".microsoft.com",
          ".live.com",
        ];
        const keep = [
          "outlook.live.com",
          "portal.microsoft.com",
          "tenant.sharepoint.com",
          "login.live.com.example.org",
          "notmicrosoftonline.com",
          "example.org",
        ];
        const cookies = [...remove, ...keep].map((domain) => ({
          name: "fixture",
          domain,
          value: "synthetic",
          path: "/non-root",
          secure: true,
          httpOnly: true,
        }));
        await observer.send("Storage.setCookies", {
          cookies: [
            ...cookies,
            {
              name: "partitioned",
              domain: ".microsoftonline.com",
              value: "synthetic",
              path: "/",
              secure: true,
              partitionKey: {
                topLevelSite: "https://example.org",
                hasCrossSiteAncestor: true,
              },
            },
          ],
        });
        const domains = async () => {
          const { cookies } = await observer.send("Storage.getCookies");
          return (cookies as { domain: string }[])
            .map((cookie) => cookie.domain)
            .sort();
        };
        expect(await domains()).toEqual(
          [...remove, ...keep, ".microsoftonline.com"].sort(),
        );
        const entry = bindings.organizationBrowser.entry;
        if (!entry) throw new Error("Missing browser fixture");
        const forget = forgetMicrosoftSignInOf(entry, () => connectCdp(url));
        expect(await forget?.()).toBe(true);
        expect(await domains()).toEqual(keep.sort());
        // A second pass must also verify the empty result.
        expect(await forget?.()).toBe(true);
        expect(await domains()).toEqual(keep.sort());
      } finally {
        observer.close();
      }
    } finally {
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    }
  },
  75_000,
);

test("only verified cleanup succeeds, and failure on one origin does not skip the others", async () => {
  const key = {
    domain: ".microsoftonline.com",
    name: "fixture",
    path: "/path",
  };
  for (const result of [
    "success",
    "origin",
    "residue",
    "malformed",
    "missing",
    "delete",
    "unavailable",
  ]) {
    const origins: unknown[] = [];
    const deletes: unknown[] = [];
    let reads = 0;
    let closed = false;
    const ok = await clearMicrosoftSignIn(async () => ({
      close: () => {
        closed = true;
      },
      send: async (method, params, session) => {
        if (method === "Target.createTarget") return { targetId: "blank" };
        if (method === "Target.attachToTarget") return { sessionId: "page" };
        if (method === "Storage.clearDataForOrigin") {
          origins.push([params, session]);
          if (result === "origin" && origins.length === 1) throw new Error();
          return {};
        }
        if (method === "Storage.getCookies") {
          reads++;
          if (reads === 1 || result === "residue")
            return { cookies: [{ ...key, value: "synthetic" }] };
          if (result === "unavailable") throw new Error();
          if (result === "malformed") return { cookies: [{}] };
          if (result === "missing") return {};
          return { cookies: [] };
        }
        deletes.push([method, params, session]);
        if (result === "delete") throw new Error();
        return {};
      },
    })).catch(() => false);
    expect(ok).toBe(result === "success");
    expect(origins).toEqual(
      microsoftSignInOrigins.map((origin) => [
        { origin, storageTypes: "all" },
        "page",
      ]),
    );
    expect(deletes).toEqual([["Network.deleteCookies", key, "page"]]);
    expect(reads).toBe(2);
    expect(closed).toBe(true);
  }
});
