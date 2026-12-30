import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../../src/browser/people/cdp";
import { initializeHandoverFolder } from "../../src/folder/initialize-folder";
import { executionOs } from "../../src/folder/platform";
import { presetProfile } from "../../src/folder/presets";
import { updateTools } from "../../src/folder/update-profile";
import { directTransport } from "../../src/integrations/executor-client";
import type { IntegrationsSeams } from "../../src/launchpad/integrations-routes";
import { startLaunchpad } from "../../src/launchpad/server";
import { parseMachineContext } from "../../src/machine/context";
import { accountDocumentPath } from "../../src/shell/account";
import { toolsEnvironmentOf } from "../../src/tools/overview";
import type { VaultHost } from "../../src/vault/flow";
import { accountDocument } from "./account-document";
import { writeOrganization } from "./catalog-folder";
import { chromeDevToolsSocket } from "./chrome-devtools";
import { fakeAiClis } from "./fake-ai-clis";
import { fakeLoginTools } from "./fake-login-tools";
import {
  integrationsWorld,
  readComposioState,
  setAccountStatus,
} from "./integrations-world";
import {
  handoverEntry,
  organizationWithEntry,
  withBrowser,
  withChatPanel,
} from "./machine-bindings";
import organization from "./machine-context.json";
import { freePort } from "./ports";

// A person at Chat who connects apps: a hosted Launchpad over the Integrace
// world, a page as small as it can be on Chat's own origin with
// `<lazurio-screen>`, and stand-ins for the services a person signs in at,
// all HTTPS behind one local gateway, in one real browser with its tabs.

export const chrome: string | null = (() => {
  const named = process.env.LAZURIO_TEST_CHROME;
  if (named !== undefined && named !== "") return named;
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
/** Whether these tests can run here: a Chrome and `openssl`. */
export const chatBrowserRuns = chrome !== null && Bun.which("openssl") !== null;

const host = "workspace.example.lazurio.io";
export const chat = `https://t3code.${host}`;
export const launchpad = `https://launchpad.${host}`;
export const composioOrganization = "First";
const environmentBrowser = `https://browser.${host}`;
const back = `${launchpad}/api/integrations/oauth/callback`;

const chatPage = `<!doctype html><html lang="cs"><meta name="viewport" content="width=device-width"><title>Chat</title>
<style>:root { color-scheme: light dark; } html, body { height: 100%; margin: 0; } lazurio-screen { height: 100%; }</style>
<lazurio-screen lang="cs"></lazurio-screen>
<script type="module">
  import "/.lazurio/shell.js";
  const screen = document.querySelector("lazurio-screen");
  window.heard = [];
  addEventListener("message", ({ data }) => heard.push(data));
  const show = () => {
    screen.setAttribute("at", new URLSearchParams(location.search).get("at") ?? "");
    screen.setAttribute("screen", location.pathname.split("/").at(-1));
  };
  addEventListener("popstate", show);
  addEventListener("lazurio-screen", ({ detail }) => {
    heard.push(detail);
    if (detail.kind !== "navigate") return;
    history.pushState(null, "", detail.at === "" ? location.pathname : "?" + new URLSearchParams({ at: detail.at }));
    show();
  });
  show();
</script></html>`;

const applicationAnswer = (
  applications: readonly Readonly<{ module: string }>[] = [],
) => ({
  status: "completed",
  isError: false,
  structured: {
    status: "completed",
    result: {
      ok: true,
      data: {
        structuredContent: {
          module: applications[0]?.module,
          deployment: "production",
          channel: "mcp",
          app_role: "user",
          person: {
            subject: "c65b8c2f-87fd-46a2-a476-211d4d395abc",
            username: "ada",
          },
        },
      },
    },
  },
});

const link = (id: string, href: string) =>
  `<p><a id="${id}" href="${href.replaceAll("&", "&amp;")}">${id}</a></p>`;

export async function chatBrowser(
  options: Readonly<{
    world?: Parameters<typeof integrationsWorld>[1];
    tools?: readonly string[];
    /** Tools with a sign-in of their own, stood in for. */
    login?: readonly ("gh" | "wacli")[];
    /** What the person's Lazurio account says they may use. */
    applications?: readonly Readonly<{ module: string }>[];
    seams?: Partial<IntegrationsSeams>;
    /** The control server of the tailnet, where the page keeps the offline
     * guide's worker. */
    tailnet?: string;
    /** The Environment's vault, a stand-in. */
    vault?: VaultHost;
    /** Whether ChatGPT and Claude can be signed in here, stood in for. */
    ai?: boolean;
  }> = {},
) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "chat-")));
  const world = await integrationsWorld(parent, options.world);
  const tools =
    options.login === undefined
      ? world.path
      : await fakeLoginTools(world.home, options.login);
  const path = options.ai ? `${await fakeAiClis(world.home)}:${tools}` : tools;
  const base = join(parent, "Lazurio");
  for (const path of ["", "organizations", "personalspace"])
    await mkdir(join(base, path), { recursive: true, mode: 0o700 });
  const preset = "hosted-organization-personal";
  const port = freePort();
  await initializeHandoverFolder(base, {
    preset,
    machine: organizationWithEntry(port, host, true),
    profile: presetProfile(preset, executionOs(process.platform)),
  });
  // Composio connects in the organization of this name (decision F42).
  await writeOrganization(base, organization.owner.organization, {
    slug: organization.owner.organization,
    state: "current",
    modules: [],
    displayName: composioOrganization,
  });
  if (options.tools !== undefined) {
    const updated = await updateTools(base, 1, [...options.tools].sort());
    if (updated.kind !== "updated") throw new Error("Tools not recorded");
  }
  const state = {
    /** The person's session at the gateway. */
    signedIn: true,
    /** Whether the Launchpad does not answer behind the gateway: nothing of
     * it, or all but what `answers` says in its place. */
    down: false as boolean | "but-answers",
    /** How much later the Launchpad answers, in ms. */
    late: 0,
    /** Whether Chat says to the Launchpad that it runs. */
    chat: false,
    /** Whether this account's Executor runs. */
    executor: true,
    /** How far the Launchpad's clock is ahead, in ms. */
    ahead: 0,
    /** What is answered in the Launchpad's place, by the path; a `Response`
     * as it is. */
    answers: new Map<string, (request: Request) => Promise<unknown>>(),
  };
  const clock = Date.now;
  Date.now = () => clock() + state.ahead;
  // The host of an Application admits a sign-in; nothing asks the network.
  const network = globalThis.fetch;
  if (options.applications !== undefined)
    globalThis.fetch = Object.assign(
      async (...asks: Parameters<typeof fetch>) => {
        const url = new URL(asks[0] instanceof Request ? asks[0].url : asks[0]);
        if (!url.hostname.endsWith(".lazurio.app")) return network(...asks);
        const metadata = `${url.origin}/.well-known/oauth-protected-resource`;
        return url.pathname === "/mcp"
          ? new Response(null, {
              status: 401,
              headers: {
                "www-authenticate": `Bearer resource_metadata="${metadata}"`,
              },
            })
          : Response.json({
              resource: `${url.origin}/mcp`,
              authorization_servers: ["https://auth.example.test"],
            });
      },
      { preconnect: network.preconnect },
    );
  const { team: _, ...owner } = organization.owner;
  const cookie = "__Secure-lazurio-workspace=valid";
  const executor = world.executorHost();
  const app = await startLaunchpad(
    base,
    undefined,
    undefined,
    undefined,
    {
      fetcher: async (url, init) => {
        if (new Headers(init.headers).get("cookie") !== cookie)
          return new Response(null, { status: 401 });
        if (String(url) === `${chat}/.well-known/t3/environment`)
          return state.chat
            ? Response.json({ environmentId: "example" })
            : new Response(null, { status: 502 });
        return String(url).endsWith(accountDocumentPath)
          ? Response.json(
              accountDocument({ applications: options.applications ?? [] }),
            )
          : new Response(null);
      },
      ownerKey: async () => "example",
      offlineTailnet: async () => options.tailnet ?? null,
      liveContext: async () =>
        parseMachineContext(
          Buffer.from(
            JSON.stringify({
              ...organization,
              owner,
              entry: withChatPanel(
                withBrowser(handoverEntry(host, port), host),
              ),
            }),
          ),
        ),
    },
    toolsEnvironmentOf({ PATH: path, HOME: world.home }, process.platform),
    options.ai
      ? {
          login: {
            reload: async () => ({ t3: { state: "not-installed" } }),
            firstChallengeMs: 5_000,
            pageGraceMs: 200,
          },
        }
      : {},
    undefined,
    undefined,
    { home: world.home, folder: base },
    undefined,
    undefined,
    undefined,
    options.vault,
    undefined,
    {
      executor: {
        ...executor,
        // Which Application answers, as its own `get_app_context` says it.
        transport: async (input) =>
          input.path === "/api/executions"
            ? {
                kind: "answer",
                status: 200,
                type: "application/json",
                text: JSON.stringify(applicationAnswer(options.applications)),
              }
            : directTransport(input),
        ownsListener: async (...proof) =>
          state.executor && executor.ownsListener(...proof),
      },
      executorPresent: true,
      oauthCallback: back,
      environmentBrowser: async (url) => ({
        view: `${environmentBrowser}/view?url=${encodeURIComponent(url)}`,
      }),
      ...options.seams,
    },
    undefined,
    undefined,
    // Its keys are written in the test's own home, never in this account's.
    {
      platform: process.platform,
      home: world.home,
      uid: process.getuid?.(),
      user: "ada",
      today: () => "2026-12-29",
      hostKeyPath: join(parent, "ssh_host_ed25519_key.pub"),
      tailnet: async () => ({
        state: "unavailable",
        reason: "tailscale-missing",
      }),
    },
  );

  const shell = await Bun.build({
    entrypoints: [join(import.meta.dir, "..", "..", "src/shell/index.ts")],
    target: "browser",
    format: "esm",
  });
  const script = await shell.outputs[0]?.text();
  const key = join(parent, "key.pem");
  const cert = join(parent, "cert.pem");
  const made = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=example -keyout ${key} -out ${cert}`.split(
      " ",
    ),
    { stdout: "ignore", stderr: "pipe" },
  );
  if (!made.success) throw new Error(made.stderr.toString());

  /** Every page and call the browser asked for, by host and path. */
  const asked: string[] = [];
  const page = (body: string) =>
    new Response(`<!doctype html><title>service</title>${body}`, {
      headers: { "content-type": "text/html" },
    });
  /** The services: what a person can do there leads on by a link. */
  async function service(url: URL): Promise<Response> {
    const { hostname, pathname, searchParams } = url;
    if (hostname === "auth.example.test") {
      const end = `${back}?state=${searchParams.get("state")}`;
      return page(
        link("allow", `${end}&code=codeCanary0001`) +
          link("deny", `${end}&error=access_denied`),
      );
    }
    if (hostname === "connect.composio.dev") {
      const id = `ca_${/lk_fake(\d+)$/.exec(pathname)?.[1]}`;
      if (searchParams.has("allow")) {
        await setAccountStatus(world.home, id, "ACTIVE");
        return page("<p id=done>Connected</p>");
      }
      return page(link("allow", `${pathname}?allow`));
    }
    if (hostname === "dashboard.composio.dev") {
      const login = searchParams.get("cliKey") ?? "";
      if (searchParams.has("allow")) {
        await writeFile(join(world.home, ".fake-composio", "approve"), login);
        return page("<p id=done>Signed in</p>");
      }
      return page(link("allow", `/?cliKey=${login}&allow`));
    }
    return new Response("nothing here", { status: 404 });
  }
  const gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    async fetch(request) {
      const url = new URL(request.url);
      const { hostname } = url;
      asked.push(`${hostname}${url.pathname}`);
      if (hostname === new URL(chat).hostname) {
        if (url.pathname === "/.lazurio/shell.js")
          return new Response(script, {
            headers: { "content-type": "text/javascript" },
          });
        if (!url.pathname.startsWith("/.lazurio/"))
          return new Response(chatPage, {
            headers: { "content-type": "text/html" },
          });
      } else if (hostname === new URL(environmentBrowser).hostname)
        return page("<p>Environment browser</p>");
      else if (hostname !== new URL(launchpad).hostname) return service(url);
      if (hostname !== new URL(chat).hostname && !state.signedIn)
        return new Response("sign in", {
          status: 401,
          headers: { "content-security-policy": "frame-ancestors 'none'" },
        });
      const stub =
        state.down === true ? undefined : state.answers.get(url.pathname);
      if (stub !== undefined) {
        const said = await stub(request);
        return said instanceof Response ? said : Response.json(said);
      }
      if (state.down)
        return new Response("<h1>Bad gateway</h1>", { status: 502 });
      // It would ask the Codex that really runs on this computer.
      if (url.pathname.startsWith("/api/connections"))
        return Response.json({ error: "not stood in for" }, { status: 503 });
      if (state.late > 0) await Bun.sleep(state.late);
      const headers = new Headers(request.headers);
      headers.set("host", `launchpad.${host}`);
      headers.set("cookie", cookie);
      headers.delete("accept-encoding");
      return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body: request.body,
        redirect: "manual",
        signal: request.signal,
      });
    },
  });

  const profile = join(parent, "chrome");
  const child = Bun.spawn(
    [
      chrome as string,
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      // Only this test's own hosts, on this computer.
      `--host-resolver-rules=MAP * 127.0.0.1:${gateway.port}`,
      "--ignore-certificate-errors",
      // One DevTools session of a tab sees its frame too.
      "--disable-site-isolation-trials",
      "--disable-features=IsolateOrigins,site-per-process",
      "--no-sandbox",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const cdp = await connectCdp(await chromeDevToolsSocket(profile));

  type Tree = Readonly<{
    frame: Readonly<{ id: string }>;
    childFrames?: readonly Tree[];
  }>;
  type Target = Readonly<{ targetId: string; type: string; url: string }>;
  // The tab the person looks at: every other one is hidden, as in their own
  // browser, so reading a tab first goes to it.
  let front = "";
  async function attach(targetId: string) {
    const { sessionId } = (await cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    })) as { sessionId: string };
    const send = (method: string, params: Record<string, unknown> = {}) =>
      cdp.send(method, params, sessionId);
    await send("Page.enable");
    async function look() {
      if (front === targetId) return;
      front = targetId;
      await send("Page.bringToFront");
    }
    async function evaluate(expression: string, contextId?: number) {
      const { result, exceptionDetails } = (await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
        ...(contextId === undefined ? {} : { contextId }),
      })) as { result: { value: unknown }; exceptionDetails?: unknown };
      if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
      return result.value;
    }
    return {
      targetId,
      send,
      async page(expression: string) {
        await look();
        return evaluate(expression);
      },
      /** Inside the tab's frame; null while there is none. */
      async frame(expression: string) {
        await look();
        const { frameTree } = (await send("Page.getFrameTree")) as {
          frameTree: Tree;
        };
        const id = frameTree.childFrames?.[0]?.frame.id;
        if (id === undefined) return null;
        const { executionContextId } = (await send("Page.createIsolatedWorld", {
          frameId: id,
        })) as { executionContextId: number };
        return evaluate(expression, executionContextId);
      },
      open: (url: string) => send("Page.navigate", { url }),
      close: () => cdp.send("Target.closeTarget", { targetId }),
      /** The addresses in the tab's history, the current one last or not. */
      async history(): Promise<readonly string[]> {
        const { entries } = (await send("Page.getNavigationHistory")) as {
          entries: readonly Readonly<{ url: string }>[];
        };
        return entries.map(({ url }) => url);
      },
      async picture(
        path: string,
        width: number,
        height: number,
        dark: boolean,
      ) {
        await send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 2,
          mobile: width < 600,
        });
        await send("Emulation.setEmulatedMedia", {
          features: [
            { name: "prefers-color-scheme", value: dark ? "dark" : "light" },
          ],
        });
        await Bun.sleep(600);
        const { data } = (await send("Page.captureScreenshot")) as {
          data: string;
        };
        await writeFile(path, Buffer.from(data, "base64"));
      },
    };
  }
  const targets = async () =>
    (
      (await cdp.send("Target.getTargets")) as {
        targetInfos: readonly Target[];
      }
    ).targetInfos.filter(({ type }) => type === "page");
  const known = new Set<string>();
  const first = (await targets())[0];
  if (first === undefined) throw new Error("no tab");
  known.add(first.targetId);
  return {
    asked,
    base,
    state,
    world,
    chat: await attach(first.targetId),
    composio: () => readComposioState(world.home),
    /** The tab the person's last click opened. */
    async opened() {
      for (const deadline = performance.now() + 10_000; ; await Bun.sleep(50)) {
        const tab = (await targets()).find((each) => !known.has(each.targetId));
        if (tab !== undefined) {
          known.add(tab.targetId);
          front = tab.targetId;
          return attach(tab.targetId);
        }
        if (performance.now() > deadline) throw new Error("no new tab");
      }
    },
    tabs: async () => (await targets()).length,
    async close() {
      Date.now = clock;
      globalThis.fetch = network;
      cdp.close();
      child.kill();
      await child.exited;
      gateway.stop(true);
      await app.close();
      await world.executor.stop();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

export type ChatBrowser = Awaited<ReturnType<typeof chatBrowser>>;
export type Tab = ChatBrowser["chat"];

/** Asks until the answer is the expected one; the last answer otherwise. */
export async function settles(
  ask: () => Promise<unknown>,
  expected: (answer: unknown) => boolean,
  withinMs = 20_000,
): Promise<unknown> {
  const deadline = performance.now() + withinMs;
  let answer: unknown;
  do {
    answer = await ask().catch((error) => String(error));
    if (expected(answer)) return answer;
    await Bun.sleep(50);
  } while (performance.now() < deadline);
  throw new Error(`It stayed: ${JSON.stringify(answer)}`);
}

export const says = (where: Tab["page"], text: string) =>
  settles(
    () => where("document.body.innerText"),
    (shown) => typeof shown === "string" && shown.includes(text),
  );
/** Presses what has this name, in `inside` where that is given. */
export const press = (where: Tab["page"], name: string, inside = "document") =>
  settles(
    () =>
      where(`(() => {
        const found = [...(${inside})?.querySelectorAll("a, button") ?? []]
          .find((each) => each.innerText.trim().startsWith(${JSON.stringify(name)}) && !each.disabled);
        found?.click();
        return found !== undefined;
      })()`),
    (pressed) => pressed === true,
  );
export const at = (tab: Tab) => tab.page("location.href");
export const reaches = async (tab: Tab, start: string) => {
  await settles(
    () => at(tab),
    (url) => typeof url === "string" && url.startsWith(start),
  ).catch(async (error) => {
    throw new Error(`${error} ${await tab.page("document.body.innerText")}`);
  });
};
export const answer = async (tab: Tab, id: "allow" | "deny") => {
  await settles(
    () =>
      tab.page(
        `document.getElementById("${id}")?.click() ?? document.getElementById("${id}") !== null`,
      ),
    (clicked) => clicked === true,
  );
};
/** Types into the field with this label, as a person does. */
export const types = (tab: Tab, label: string, text: string) =>
  settles(
    () =>
      tab.page(`(() => {
        const field = [...document.querySelectorAll("input")].find((each) =>
          [each.labels?.[0]?.innerText, each.ariaLabel].some((name) => name?.startsWith(${JSON.stringify(label)})));
        field?.focus();
        field?.select();
        return field !== undefined && document.execCommand("insertText", false, ${JSON.stringify(text)});
      })()`),
    (typed) => typed === true,
  );

/** The pages of the Launchpad's own among what the browser asked for. */
export const oldPages = (asked: readonly string[]) => {
  const { hostname } = new URL(launchpad);
  return asked.filter(
    (path) =>
      path.startsWith(hostname) &&
      !/^\/(api|step|screen|\.lazurio)\//.test(path.slice(hostname.length)) &&
      path !== `${hostname}/favicon.ico`,
  );
};
