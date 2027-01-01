import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { privatePage, shellSource } from "../src/launchpad/page";
import { startLaunchpad } from "../src/launchpad/server";
import { screenPageHeaders } from "../src/launchpad/web";
import { parseMachineContext } from "../src/machine/context";
import { screenPagePaths, stepPagePaths } from "../src/shell/screen-protocol";
import {
  handoverEntry,
  organizationWithEntry,
  withChatPanel,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import { freePort } from "./fixtures/ports";

// The Platform's web (apps/web), which `<lazurio-screen>` frames in Chat
// (F36's addendum of 2026-12-26): served only by a hosted Launchpad, behind
// the gateway's admission, and only where the handover permits Chat's own
// left panel. Everywhere else the Launchpad answers as it did before, also to
// what only the screens ask for.

test("a hosted Launchpad serves a screen, its files and what only it asks for to an admitted person, and only while the handover permits Chat's left panel", async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "web-")));
  const folder = join(parent, "Lazurio");
  for (const path of ["", "organizations", "personalspace"])
    await mkdir(join(folder, path), { mode: 0o700 });
  const root = "organizations/example_GEN3";
  const check = `${root}/.agents/skills/check/SKILL.md`;
  await mkdir(dirname(join(folder, check)), { recursive: true, mode: 0o700 });
  await writeFile(join(folder, check), "---\ndescription: x\n---\n");
  const preset = "hosted-organization-personal";
  const host = "workspace.example.lazurio.io";
  const port = freePort();
  await initializeHandoverFolder(folder, {
    preset,
    machine: organizationWithEntry(port, host),
    profile: presetProfile(preset, executionOs(process.platform)),
  });
  const { team: _, ...owner } = organization.owner;
  let permitted = true;
  const app = await startLaunchpad(folder, undefined, undefined, undefined, {
    fetcher: async (_url, init) =>
      new Response(null, {
        status:
          new Headers(init.headers).get("cookie") ===
          "__Secure-lazurio-workspace=valid"
            ? 200
            : 401,
      }),
    liveContext: async () => {
      const entry = handoverEntry(host, port);
      return parseMachineContext(
        Buffer.from(
          JSON.stringify({
            ...organization,
            owner,
            entry: permitted ? withChatPanel(entry) : entry,
          }),
        ),
      );
    },
  });
  try {
    const get = (path: string, cookie = "__Secure-lazurio-workspace=valid") =>
      fetch(`http://127.0.0.1:${port}${path}`, {
        headers: { host: `launchpad.${host}`, cookie },
      });
    const page = await get("/screen/files");
    expect(page.status).toBe(200);
    // The Chat alone may frame it, not the Launchpad and no other app, and
    // it loads nothing from elsewhere.
    const policy = page.headers.get("content-security-policy") ?? "";
    expect(policy).toContain(`frame-ancestors https://t3code.${host}`);
    expect(policy).toContain("default-src 'self'");
    expect(policy).not.toContain("https://launchpad.");
    const own = "img-src 'self' blob: data:";
    expect(policy).toContain(`${own};`);
    const pictures: Record<string, string> = {
      "/screen/apps": " https://raw.githubusercontent.com",
      "/screen/settings":
        " https://github.com https://avatars.githubusercontent.com",
    };
    for (const path of screenPagePaths) {
      const headers = (await get(path)).headers;
      expect(headers.get("content-security-policy")).toBe(
        policy.replace(own, `${own}${pictures[path] ?? ""}`),
      );
    }
    // A step of a screen has a tab of its own and nobody frames it.
    for (const path of stepPagePaths) {
      const step = await get(path);
      expect(step.status).toBe(200);
      expect(step.headers.get("content-security-policy")).toBe(
        policy.replace(
          `frame-ancestors https://t3code.${host}`,
          "frame-ancestors 'none'",
        ),
      );
      expect((await get(path, "none")).status).toBe(401);
    }
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(page.headers.get("cache-control")).toBe("no-store");
    const html = await page.text();
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('id="lazurio-boot"');

    // What the page names is there, for good and as what it is.
    const files = [...html.matchAll(/"(\/\.lazurio\/web\/[^"]+)"/g)].map(
      ([, path]) => path as string,
    );
    expect(files.map((path) => path.split(".").at(-1)).sort()).toEqual([
      "css",
      "js",
      "txt",
    ]);
    for (const path of files) {
      const file = await get(path);
      expect(file.status).toBe(200);
      expect(file.headers.get("cache-control")).toBe(
        "public, max-age=31536000, immutable",
      );
      expect(file.headers.get("content-type")).toMatch(
        path.endsWith(".js")
          ? /^text\/javascript/
          : path.endsWith(".css")
            ? /^text\/css/
            : /^text\/plain/,
      );
      // The licences of what those files carry code of.
      if (path.endsWith(".txt"))
        expect(await file.text()).toMatch(
          /^T3 Code\n[\s\S]*\neffect [\s\S]*\nreact [\s\S]*\ntailwindcss /,
        );
      expect((await get(path, "none")).status).toBe(401);
    }
    expect((await get("/.lazurio/web/chunk-00000000.js")).status).toBe(404);

    // What only the screens ask for answers where they do.
    const skills = "/api/skills";
    const answers = [
      skills,
      `${skills}/document?path=${check}`,
      `${skills}/write?root=${root}`,
    ];
    for (const path of ["/screen/files", ...answers]) {
      expect((await get(path)).status).toBe(200);
      expect((await get(path, "none")).status).toBe(401);
    }
    permitted = false;
    for (const path of [
      "/screen/files",
      ...stepPagePaths,
      ...files,
      ...answers,
    ])
      expect((await get(path)).status).toBe(404);
    expect((await get("/")).status).toBe(200);
  } finally {
    await app.close();
    await rm(parent, { recursive: true, force: true });
  }
}, 60_000);

test("the Launchpad's own page serves no screen, and the shell's script, which every app loads, carries nothing of the web", async () => {
  await privatePage(async (get) => {
    for (const path of [...screenPagePaths, ...stepPagePaths])
      expect((await get(path)).status).toBe(404);
    return true;
  });
  // Only a step page may show the Environment browser, for its sign-in.
  const entry = { t3codeOrigin: "https://t3code.example.test" };
  const policy = (path: string, browser: string | null) =>
    screenPageHeaders(entry, path, browser)["Content-Security-Policy"];
  const browser = "https://browser.example.test";
  expect(policy("/step/connections", browser)).toContain(
    `frame-src ${browser};`,
  );
  expect(policy("/step/connections", null)).not.toContain("frame-src");
  expect(policy("/screen/connections", browser)).not.toContain("frame-src");
  // Bots of the same Environment place a screen too, and never a step.
  const both = { ...entry, mausbotOrigin: "https://mausbot.example.test" };
  const framed = (path: string) =>
    screenPageHeaders(both, path)["Content-Security-Policy"];
  expect(framed("/screen/apps")).toEndWith(
    "frame-ancestors https://t3code.example.test https://mausbot.example.test",
  );
  expect(framed("/step/connections")).toEndWith("frame-ancestors 'none'");
  for (const name of ["react", "effect/", "gt-react", "tailwind"])
    expect(shellSource).not.toContain(name);
});
