import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { chatPageOf, opensPage } from "../src/launchpad/chat-pages";
import { settingsSections as launchpadSections } from "../src/launchpad/routes";
import { startLaunchpad } from "../src/launchpad/server";
import { parseMachineContext } from "../src/machine/context";
import {
  screenPagePaths,
  settingsSections,
  stepPagePaths,
} from "../src/shell/screen-protocol";
import {
  handoverEntry,
  organizationWithEntry,
  withAudience,
  withChatPanel,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import { freePort } from "./fixtures/ports";

// An address of the Launchpad's own page opens the same thing in Lazurio
// Chat (F36's addendum of 2026-12-29), only where the handover permits
// Chat's left panel and only while Chat answers.

const chat = "https://t3code.example.test";
const server = "own-server";
const id = "abcdefghijklmnopqrstuvwx";

test("every page of the Launchpad that Chat has too has its address there", () => {
  const pages: Record<string, string> = {
    "/": "/lazurio/apps",
    "/o/example": "/lazurio/apps",
    "/o/example/sales": "/lazurio/apps?at=app%2Fexample%2Fsales",
    "/o/example/sales/": "/lazurio/apps?at=app%2Fexample%2Fsales",
    "/o/example/productionspace/site":
      "/lazurio/apps?at=app%2Fexample%2Fproductionspace%2Fsite",
    "/o/example/guest/Home/sales":
      "/lazurio/apps?at=app%2Fexample%2Fguest%2FHome%2Fsales",
    "/marketplace": "/lazurio/apps?at=templates",
    "/marketplace/deals": "/lazurio/apps?at=templates%2Fdeals",
    "/files": "/lazurio/files",
    "/files/": "/lazurio/files",
    "/files/Plans%20100%25/a%26b.pdf":
      "/lazurio/files?at=Plans%20100%25%2Fa%26b.pdf",
    "/downloads": "/lazurio/files?at=%2Fdownloads",
    "/downloads/": "/lazurio/files?at=%2Fdownloads",
    "/downloads/Bills/a%26b.pdf":
      "/lazurio/files?at=%2Fdownloads%2FBills%2Fa%26b.pdf",
    "/integrations": "/lazurio/connections",
    "/integrations/connected": "/lazurio/connections",
    "/integrations/custom": "/lazurio/connections",
    "/integrations/app/gmail": "/lazurio/connections?at=app%2Fgmail",
    "/vault": "/settings/lazurio/vault",
    "/settings/vault": "/settings/lazurio/vault",
    "/settings": "/settings/lazurio/environment",
    "/settings/": "/settings/lazurio/environment",
    "/settings/start": "/settings/lazurio/start",
    "/settings/general": "/settings/lazurio/agents",
    "/settings/communication": "/settings/lazurio/agents",
    "/settings/machine": "/settings/lazurio/environment",
    "/settings/tools": "/lazurio/connections?at=tools",
    "/settings/buddy": "/settings/lazurio/environment",
    "/settings/connections": "/settings/lazurio/devices",
    "/settings/ssh": "/settings/lazurio/devices",
  };
  for (const [old, page] of Object.entries(pages))
    expect([old, chatPageOf(old, chat)]).toEqual([old, chat + page]);
  for (const section of launchpadSections) {
    const name = chatPageOf(`/settings/${section}`, chat)?.split("/").at(-1);
    if (name !== undefined && section !== "tools")
      expect(settingsSections as readonly string[]).toContain(name);
  }
});

test("the form of an own server is its step, the one it names", () => {
  const forms = {
    "/integrations/custom/new": "server",
    [`/integrations/custom/server/${server}`]: `server/${server}`,
  };
  for (const [old, at] of Object.entries(forms)) {
    expect(chatPageOf(old, chat)).toBe(
      `/step/connections?at=${encodeURIComponent(at)}`,
    );
  }
});

test("an agent's request for a secret is its step", () => {
  for (const old of [`/vault/requests/${id}`, `/settings/vault/requests/${id}`])
    expect(chatPageOf(old, chat)).toBe(
      `/step/settings?at=${encodeURIComponent(`vault/request/${id}`)}`,
    );
});

test("what Chat has not, and what is no page of the Launchpad's own, stays", () => {
  for (const path of [
    "/settings/recovery",
    "/settings/unknown",
    "/memory",
    "/downloads/.hidden",
    "/files/.hidden",
    "/service/site",
    "/unknown",
    "/o/example/sales/more",
    "/new-tab",
    "/api/entry",
    "/.lazurio/shell.js",
    "/.lazurio/shell.json",
    ...screenPagePaths,
    ...stepPagePaths,
  ])
    expect([path, chatPageOf(path, chat)]).toEqual([path, null]);
});

const navigation = {
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
};

test("only a navigation of a whole tab with nothing asked of the page opens one", () => {
  const opens = (
    headers: Record<string, string>,
    search = "",
    method = "GET",
  ) =>
    opensPage(
      { method, headers: new Headers({ ...navigation, ...headers }) },
      search,
    );
  expect(opens({})).toBe(true);
  // As the offline guide's worker passes it on.
  expect(opens({ "sec-fetch-dest": "empty" })).toBe(true);
  expect(opens({ "sec-fetch-dest": "iframe" })).toBe(false);
  expect(opens({ "sec-fetch-mode": "cors" })).toBe(false);
  expect(opens({}, "?connected=1")).toBe(false);
  expect(opens({}, "", "HEAD")).toBe(false);
  expect(opensPage({ method: "GET", headers: new Headers() }, "")).toBe(false);
});

test("only App versions that recognize an Environment in Chat follow the browser", () => {
  const opens = (token: string) =>
    opensPage(
      {
        method: "GET",
        headers: new Headers({
          ...navigation,
          "user-agent": `Mozilla/5.0 ${token} LazurioImageSave/1`,
        }),
      },
      "",
    );
  for (const version of [
    "0.1.16",
    "0.1.17",
    "0.2.0",
    "1.0.0",
    "0.1.17-nightly.20261230.1",
  ])
    expect(opens(`LazurioApp/${version}`)).toBe(true);
  for (const token of [
    "LazurioApp/0.1.15",
    "LazurioApp/0.1.16-nightly.20261228.285",
    "LazurioApp/",
    "LazurioApp",
    "LazurioApp/unknown",
    "LazurioApp/1.0",
    "LazurioApp/1.0.0-extra",
    "LazurioApp/1.0.0junk",
    "LazurioApp/1.0.0 LazurioApp/0.1.15",
  ])
    expect(opens(token)).toBe(false);
});

const session = "__Secure-lazurio-workspace=valid";

/** A hosted Launchpad, a public one with `audience`, and what it asks Chat. */
async function hosted(audience = false) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "pages-")));
  const folder = join(parent, "Lazurio");
  for (const path of ["", "organizations", "personalspace"])
    await mkdir(join(folder, path), { mode: 0o700 });
  const preset = "hosted-organization-personal";
  const host = "workspace.example.lazurio.io";
  const chat = `https://t3code.${host}`;
  const port = freePort();
  await initializeHandoverFolder(folder, {
    preset,
    machine: organizationWithEntry(port, host, false, false, audience),
    profile: presetProfile(preset, executionOs(process.platform)),
  });
  const { team: _, ...owner } = organization.owner;
  const state = {
    permitted: true,
    answers: async (): Promise<Response> =>
      Response.json({ environmentId: "example" }),
  };
  const asked: string[] = [];
  const app = await startLaunchpad(folder, undefined, undefined, undefined, {
    fetcher: async (url, init) => {
      const cookie = new Headers(init.headers).get("cookie");
      if (!url.startsWith(chat))
        return new Response(null, { status: cookie === session ? 200 : 401 });
      asked.push(`${url} ${cookie} ${init.redirect}`);
      return state.answers();
    },
    liveContext: async () => {
      const entry = audience
        ? withAudience(handoverEntry(host, port))
        : handoverEntry(host, port);
      return parseMachineContext(
        Buffer.from(
          JSON.stringify({
            ...organization,
            owner,
            entry: state.permitted ? withChatPanel(entry) : entry,
          }),
        ),
      );
    },
  });
  const get = (
    path: string,
    headers: Record<string, string> = {},
    cookie = `other=1; ${session}`,
  ) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      redirect: "manual",
      headers: {
        host: `launchpad.${host}`,
        cookie,
        ...navigation,
        ...headers,
      },
    });
  return {
    asked,
    state,
    get,
    async close() {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

test.skipIf(process.platform === "win32")(
  "the Launchpad leads to Chat only while Chat answers this person and the handover permits it; otherwise its own page answers",
  async () => {
    const at = await hosted();
    const { asked, get } = at;
    try {
      const leads = async (path: string, to: string, headers = {}) => {
        const answer = await get(path, headers);
        expect([path, answer.status, answer.headers.get("location")]).toEqual([
          path,
          302,
          `https://t3code.workspace.example.lazurio.io${to}`,
        ]);
        expect(answer.headers.get("cache-control")).toBe("no-store");
      };
      const stays = async (...of: Parameters<typeof get>) => {
        const answer = await get(...of);
        expect([of[0], answer.headers.get("location")]).toEqual([of[0], null]);
        return answer.status;
      };

      const app = { "user-agent": "Mozilla/5.0 LazurioApp/0.1.16" };
      await leads("/", "/lazurio/apps");
      await leads("/", "/lazurio/apps", app);
      await leads("/files", "/lazurio/files");
      await leads("/downloads", "/lazurio/files?at=%2Fdownloads");
      await leads("/settings/tools", "/lazurio/connections?at=tools");
      await leads(
        "/integrations/app/gmail",
        "/lazurio/connections?at=app%2Fgmail",
      );
      await leads("/settings/start", "/settings/lazurio/start");
      expect(
        (await get("/integrations/custom/new")).headers.get("location"),
      ).toBe("/step/connections?at=server");
      // Only the Environment's session goes to Chat, and nowhere on.
      expect(new Set(asked)).toEqual(
        new Set([
          `https://t3code.workspace.example.lazurio.io/.well-known/t3/environment ${session} manual`,
        ]),
      );

      // What stays never asks Chat.
      asked.length = 0;
      expect(await stays("/settings/recovery")).toBe(200);
      expect(await stays("/settings/tools?launchpad")).toBe(200);
      expect(await stays("/files?launchpad")).toBe(200);
      expect(await stays("/", { "user-agent": "x LazurioApp/0.1.15" })).toBe(
        200,
      );
      expect(await stays("/screen/files")).toBe(200);
      expect(await stays("/step/connections")).toBe(200);
      expect(await stays("/", {}, "none")).toBe(401);
      expect(asked).toEqual([]);

      const nobody: readonly (() => Promise<Response>)[] = [
        async () => new Response("Bad gateway", { status: 502 }),
        async () => new Response(null, { status: 302 }),
        async () => new Response("<!doctype html>"),
        async () => Response.json({}),
        async () => Promise.reject(new Error("refused")),
      ];
      for (const answer of nobody) {
        at.state.answers = answer;
        expect(await stays("/")).toBe(200);
        expect(await stays("/files")).toBe(200);
      }

      at.state.answers = async () =>
        Response.json({ environmentId: "example" });
      asked.length = 0;
      at.state.permitted = false;
      expect(await stays("/", app)).toBe(200);
      expect(await stays("/")).toBe(200);
      expect(await stays("/files")).toBe(200);
      expect(asked).toEqual([]);
    } finally {
      await at.close();
    }
  },
  60_000,
);

test.skipIf(process.platform === "win32")(
  "a public Environment keeps every page of its Launchpad",
  async () => {
    const at = await hosted(true);
    try {
      for (const path of ["/", "/files", "/settings/start"]) {
        const answer = await at.get(path);
        expect([path, answer.status]).toEqual([path, 200]);
      }
      expect(at.asked).toEqual([]);
    } finally {
      await at.close();
    }
  },
  60_000,
);
