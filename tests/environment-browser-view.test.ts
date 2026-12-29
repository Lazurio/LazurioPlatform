import { afterEach, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Hold,
  type Holds,
  holdsReader,
  noHolds,
  processStart,
} from "../src/browser/contract/node";
import type { TabFacts } from "../src/browser/contract/platform";
import {
  appShellOrigin,
  chatStrip,
  viewFrameAncestors as frameAncestors,
  navigableAddress,
  type ServerProcess,
} from "../src/browser/contract/pure";
import type { CdpConnection, CdpEvent } from "../src/browser/people/cdp";
import { incomingFiles } from "../src/browser/people/downloads";
import {
  browserExtensionFiles,
  browserExtensionWorker,
  browserExtensionWorkerOf,
  writeBrowserExtension,
} from "../src/browser/people/extension";
import {
  BrowserHub,
  type HubSeams,
  jpegSize,
  pictureFrames,
  screencastFor,
  type Viewer,
} from "../src/browser/people/hub";
import {
  type ClientMessage,
  decodeFrame,
  onlyWatches,
  type ServerMessage,
} from "../src/browser/people/protocol";
import { parseServeArgs } from "../src/browser/people/serve";
import {
  classifyRequest,
  pageHeaders,
  startViewService,
  type ViewService,
} from "../src/browser/people/service";
import {
  closeTab,
  listTabs,
  openTab,
  restoreTab,
} from "../src/launchpad/new-tab/hub-client";
import {
  parseEmbeddedIdentity,
  viewIdentityElementId,
} from "../src/shell/identity-protocol";
import type { EnvironmentIdentity } from "../src/shell/view";

// The people's view of the Environment browser (decision F39) against a
// scripted DevTools peer: no Chrome runs, every call is recorded and
// answered the way Chrome answers it.

const origin = "https://browser.pilot.example.lazurio.io";
const host = new URL(origin).host;

// The smallest bytes `jpegSize` reads: SOI and a baseline SOF0 of 3×2.
const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01,
  0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
]);

type Call = {
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
};
type Target = {
  targetId: string;
  url: string;
  title: string;
  openerId?: string;
  canAccessOpener?: boolean;
};

const id = (n: number) => n.toString(16).toUpperCase().padStart(32, "0");
const firstWindow = id(0xb1a4c);
const testBoot = "6f2c1d0e-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const blankWindow = { targetId: firstWindow, url: "about:blank", title: "" };

/** A browser target that answers like Chrome for what the hub asks. */
class FakeBrowser {
  readonly targets = new Map<string, Target>();
  readonly calls: Call[] = [];
  private listeners: ((event: CdpEvent) => void)[] = [];
  private closers: (() => void)[] = [];
  private next = 100;
  connections = 0;
  open = false;
  /** What the page's selection and title read as. */
  selection = "";
  /** Holds the next selection read until it is opened (ordering tests). */
  gate: Promise<void> | null = null;
  pageTitle = "Stránka z dokumentu";
  /** What `Runtime.getHeapUsage` answers in each tab's session: its heap,
   * an error, or nothing ever; 1 MB of 2 MB unless named. */
  readonly heaps = new Map<
    string,
    { usedSize: number; totalSize: number } | "fail" | "hang"
  >();
  /** When each `Runtime.getHeapUsage` was asked (`performance.now()`). */
  readonly heapAskedAt: number[] = [];
  /** Decision F57: how many milliseconds ago each tab's page last had input
   * (none unless named), the tabs whose focused field has unsaved input,
   * and those whose `beforeunload` objects to closing. */
  readonly inputAgo = new Map<string, number>();
  readonly unsaved = new Set<string>();
  readonly beforeUnload = new Set<string>();
  /** The browser's own id, as its socket's address names it; a new one
   * stands for a restarted browser. */
  browserId: string | undefined = undefined;
  /** Runs while a page answers whether it has unsaved input, and when the
   * hub asks a page to close: an agent can come at that very moment. */
  onUnsavedRead: ((target: string) => void) | null = null;
  onPageClose: ((target: string) => void) | null = null;
  /** How many times `Page.getNavigationHistory` fails first, as Chrome's
   * does while a navigation swaps the page's process. */
  historyFailures = 0;
  /** How many times `Page.startScreencast` fails first, for the same reason. */
  screencastFailures = 0;
  /** A tab can close before Chrome answers a command. */
  holdReply: { method: string; until: Promise<void> } | null = null;
  /** What `Page.getNavigationHistory` answers, where a test names it. */
  history: {
    currentIndex: number;
    entries: { id: number; url?: string }[];
  } | null = null;

  /** Chrome's first window (the unit starts it with `about:blank`), which
   * the hub keeps as its own blank window unless `blank` is false. */
  constructor(initial: Target[] = [], blank = true) {
    if (blank) this.targets.set(firstWindow, { ...blankWindow });
    for (const target of initial) this.targets.set(target.targetId, target);
  }

  connect = async (): Promise<CdpConnection> => {
    this.connections++;
    this.open = true;
    this.listeners = [];
    this.closers = [];
    return {
      send: async (method, params = {}, sessionId) => {
        if (!this.open) throw new Error("closed");
        const expression = String(
          (params as { expression?: unknown }).expression,
        );
        if (
          method === "Runtime.evaluate" &&
          expression.includes("getSelection") &&
          this.gate !== null
        ) {
          // The page's answer is what it was when the read was asked.
          const answer = this.selection;
          await this.gate;
          this.calls.push({
            method,
            params: { ...params },
            ...(sessionId === undefined ? {} : { sessionId }),
          });
          return { result: { value: answer } };
        }
        if (method === "Runtime.getHeapUsage") {
          this.heapAskedAt.push(performance.now());
          this.calls.push({
            method,
            params: { ...params },
            ...(sessionId === undefined ? {} : { sessionId }),
          });
          const heap = this.heaps.get(String(sessionId).slice("S-".length));
          if (heap === "hang") return new Promise(() => {});
          if (heap === "fail") throw new Error(`${method}: Target closed`);
          return heap ?? { usedSize: 1_000_000, totalSize: 2_000_000 };
        }
        this.calls.push({
          method,
          params: { ...params },
          ...(sessionId === undefined ? {} : { sessionId }),
        });
        if (this.holdReply?.method === method) await this.holdReply.until;
        return this.answer(
          method,
          params as Record<string, unknown>,
          sessionId,
        );
      },
      onEvent: (listener) => {
        this.listeners.push(listener);
      },
      onClose: (listener) => {
        this.closers.push(listener);
      },
      close: () => this.drop(),
      ...(this.browserId === undefined ? {} : { browser: this.browserId }),
    };
  };

  drop(): void {
    if (!this.open) return;
    this.open = false;
    for (const closer of this.closers.splice(0)) closer();
  }

  emit(method: string, params: Record<string, unknown>, sessionId?: string) {
    for (const listener of this.listeners)
      listener({ method, params, ...(sessionId ? { sessionId } : {}) });
  }

  created(target: Target): void {
    this.targets.set(target.targetId, target);
    this.emit("Target.targetCreated", {
      targetInfo: { type: "page", attached: false, ...target },
    });
  }

  called(method: string): Call[] {
    return this.calls.filter((call) => call.method === method);
  }

  private answer(
    method: string,
    params: Record<string, unknown>,
    sessionId?: string,
  ): Record<string, unknown> {
    switch (method) {
      case "Page.startScreencast":
        if (this.screencastFailures > 0) {
          this.screencastFailures--;
          throw new Error("Not attached to an active page");
        }
        return {};
      case "Target.getTargets":
        return {
          targetInfos: [...this.targets.values()].map((target) => ({
            type: "page",
            attached: false,
            ...target,
          })),
        };
      case "Target.setDiscoverTargets":
        for (const target of this.targets.values())
          this.emit("Target.targetCreated", {
            targetInfo: { type: "page", attached: false, ...target },
          });
        return {};
      case "Target.attachToTarget":
        return { sessionId: `S-${params.targetId}` };
      case "Target.createTarget": {
        const targetId = id(this.next++);
        queueMicrotask(() =>
          this.created({ targetId, url: String(params.url), title: "" }),
        );
        return { targetId };
      }
      case "Target.closeTarget":
        this.targets.delete(String(params.targetId));
        queueMicrotask(() =>
          this.emit("Target.targetDestroyed", { targetId: params.targetId }),
        );
        return { success: true };
      case "Page.close": {
        // As Chrome: the page's `beforeunload` may object, else it closes.
        const target = String(sessionId).slice("S-".length);
        this.onPageClose?.(target);
        if (this.beforeUnload.has(target))
          queueMicrotask(() =>
            this.emit(
              "Page.javascriptDialogOpening",
              { type: "beforeunload", message: "", url: "" },
              sessionId,
            ),
          );
        else {
          this.targets.delete(target);
          queueMicrotask(() =>
            this.emit("Target.targetDestroyed", { targetId: target }),
          );
        }
        return {};
      }
      case "Page.getFrameTree":
        return { frameTree: { frame: { id: `F-${sessionId}` } } };
      case "Page.getNavigationHistory":
        if (this.historyFailures > 0) {
          this.historyFailures -= 1;
          throw new Error(
            "Page.getNavigationHistory: Not attached to an active page",
          );
        }
        return (
          this.history ?? {
            currentIndex: 1,
            entries: [{ id: 1 }, { id: 2 }, { id: 3 }],
          }
        );
      case "Page.captureScreenshot":
        return { data: jpeg.toString("base64") };
      case "Page.getLayoutMetrics":
        return {
          cssVisualViewport: { clientWidth: 1280, clientHeight: 800 },
          cssLayoutViewport: { clientWidth: 1280, clientHeight: 800 },
        };
      case "Browser.getWindowForTarget":
        return { windowId: 7, bounds: { width: 1280, height: 885 } };
      case "Page.createIsolatedWorld":
        return { executionContextId: 3 };
      case "Runtime.evaluate": {
        const target = String(sessionId).slice("S-".length);
        const expression = String(params.expression);
        if (expression.includes("__lazurioActivity"))
          return { result: { value: this.inputAgo.get(target) ?? null } };
        if (expression.includes("defaultValue")) {
          this.onUnsavedRead?.(target);
          return { result: { value: this.unsaved.has(target) } };
        }
        return {
          result: {
            value: String(params.expression).includes("getSelection")
              ? this.selection
              : JSON.stringify({
                  title: this.pageTitle,
                  icon: "https://example.com/favicon.ico",
                }),
          },
        };
      }
      default:
        return {};
    }
  }
}

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 2_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("condition not reached");
    await settle(5);
  }
}

let root: string | undefined;
let service: ViewService | undefined;
afterEach(async () => {
  await service?.stop();
  service = undefined;
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

type HoldsState = {
  /** Targets an agent works in (a bound session whose daemon runs). */
  working?: readonly string[];
  /** Targets bound to a session whose daemon ended. */
  idle?: readonly string[];
  /** Holder strips and the targets each holds. */
  holders?: Readonly<Record<string, readonly string[]>>;
  /** What a holder file says of its app's own panel, by its strip: the
   * server that wrote it and the tabs that server has not taken over yet. */
  servers?: Readonly<
    Record<string, Readonly<{ server: ServerProcess; free?: string[] }>>
  >;
};

/** The holds a state names, as `readHolds` answers them in `holds`. */
function holdsOf(state: HoldsState): Holds {
  const holders = new Map<string, Hold[]>();
  for (const [strip, ids] of Object.entries(state.holders ?? {}))
    for (const target of ids)
      holders.set(target, [
        ...(holders.get(target) ?? []),
        {
          strip,
          label: `Strip ${strip}`,
          ...(state.servers?.[strip] === undefined
            ? {}
            : { server: state.servers[strip].server }),
          ...(state.servers?.[strip]?.free?.includes(target)
            ? { free: true as const }
            : {}),
        },
      ]);
  const working = new Map<string, string[]>();
  const bound = new Map<string, string[]>();
  for (const target of state.working ?? []) {
    working.set(target, [`codex-${target.slice(-4)}`]);
    bound.set(target, [`codex-${target.slice(-4)}`]);
  }
  for (const target of state.idle ?? [])
    bound.set(target, [`codex-${target.slice(-4)}`]);
  return { holders, working, bound };
}

async function serve(
  browser: FakeBrowser,
  options: HoldsState & {
    graceMs?: number;
    unviewedGraceMs?: number;
    releaseGraceMs?: number;
    holdsEveryMs?: number;
    reconnectMs?: number;
    /** The real reader instead of the state above. */
    holds?: () => Promise<Holds>;
    /** Whether an app's server runs, and how soon the hub looks again. */
    serverRuns?: HubSeams["serverRuns"];
    controlEveryMs?: number;
    /** How the shell names the Environment, for the page. */
    identity?: (() => Promise<EnvironmentIdentity | null>) | undefined;
    /** The cookie sweep at each connection (#504). */
    sweepCookies?: HubSeams["sweepCookies"];
    /** Where the browser's downloads are kept (F39's addendum of
     * 2026-12-01), and how soon the hub looks into its folder again. */
    downloads?: HubSeams["downloads"];
    downloadSweepMs?: number;
    /** Decision F57's times and what the hub writes down. */
    idleSleepMs?: number;
    sleepCloseMs?: number;
    wakeRetryMs?: number;
    sleepState?: HubSeams["sleepState"];
    /** F57's addendum of 2026-11-03: where the hub remembers tabs. */
    remembered?: HubSeams["remembered"];
    rememberKeepMs?: number;
    rememberRefreshMs?: number;
    /** Decision F57 point 6: a pressure source and the rule's times. */
    pressure?: HubSeams["pressure"];
    pressureEveryMs?: number;
    pressureCoolDownMs?: number;
    pressureQuietMs?: number;
  } = {},
) {
  root = await realpath(await mkdtemp(join(tmpdir(), "people-view-")));
  const logs: string[] = [];
  let state: Holds = holdsOf(options);
  let failing = false;
  let changed: (() => void) | null = null;
  const writes: string[][] = [];
  const takenAts: number[] = [];
  // The boot clock: seconds since a fixed boot, later at each reading.
  let uptime = 1_000;
  service = startViewService({
    origin,
    port: 0,
    log: (line) => logs.push(line),
    identity: options.identity,
    hub: {
      connect: browser.connect,
      ...(options.sweepCookies === undefined
        ? {}
        : { sweepCookies: options.sweepCookies }),
      ...(options.downloads === undefined
        ? {}
        : { downloads: options.downloads }),
      ...(options.downloadSweepMs === undefined
        ? {}
        : { downloadSweepMs: options.downloadSweepMs }),
      holds:
        options.holds ??
        (async () => {
          if (failing) throw new Error("unreadable");
          return state;
        }),
      ...(options.serverRuns === undefined
        ? {}
        : { serverRuns: options.serverRuns }),
      ...(options.controlEveryMs === undefined
        ? {}
        : { controlEveryMs: options.controlEveryMs }),
      watchHolds: (callback) => {
        changed = callback;
        return { retry: () => {}, stop: () => {} };
      },
      writeTabs: async (ids, takenAt) => {
        writes.push([...ids].sort());
        takenAts.push(takenAt.at);
      },
      bootClock: async () => {
        uptime += 0.01;
        return { boot: testBoot, at: uptime };
      },
      uploadDirectory: join(root, "uploads"),
      screen: { width: 1920, height: 1080 },
      log: (line) => logs.push(line),
      graceMs: options.graceMs ?? 60_000,
      unviewedGraceMs: options.unviewedGraceMs ?? options.graceMs ?? 60_000,
      releaseGraceMs: options.releaseGraceMs ?? options.graceMs ?? 60_000,
      holdsEveryMs: options.holdsEveryMs ?? 60_000,
      reconnectMs: options.reconnectMs ?? 20,
      ...(options.idleSleepMs === undefined
        ? {}
        : { idleSleepMs: options.idleSleepMs }),
      ...(options.sleepCloseMs === undefined
        ? {}
        : { sleepCloseMs: options.sleepCloseMs }),
      ...(options.wakeRetryMs === undefined
        ? {}
        : { wakeRetryMs: options.wakeRetryMs }),
      ...(options.sleepState === undefined
        ? {}
        : { sleepState: options.sleepState }),
      ...(options.remembered === undefined
        ? {}
        : { remembered: options.remembered }),
      ...(options.rememberKeepMs === undefined
        ? {}
        : { rememberKeepMs: options.rememberKeepMs }),
      ...(options.rememberRefreshMs === undefined
        ? {}
        : { rememberRefreshMs: options.rememberRefreshMs }),
      ...(options.pressure === undefined
        ? {}
        : {
            pressure: options.pressure,
            pressureEveryMs: options.pressureEveryMs ?? 20,
            pressureCoolDownMs: options.pressureCoolDownMs ?? 15_000,
            pressureQuietMs: options.pressureQuietMs ?? 60_000,
          }),
    },
  });
  await until(() => service?.hub.ready === true);
  const base = `http://127.0.0.1:${service.server.port}`;
  /** New holds, as when an app rewrites its holder file. */
  const setHolds = (next: HoldsState) => {
    state = holdsOf(next);
    changed?.();
  };
  const failHolds = (fail: boolean) => {
    failing = fail;
  };
  /** As when a watched directory changed. */
  const refresh = () => changed?.();
  return { base, logs, root, setHolds, failHolds, refresh, writes, takenAts };
}

/** The Launchpad's request to the hub on loopback (F47 point 6): no Origin,
 * no Sec-Fetch-Site, the loopback host Bun's fetch sends by itself. */
async function loopback(
  base: string,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const response = await fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(init.body === undefined
        ? {}
        : { "content-type": "application/json" }),
      ...init.headers,
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

const closedTargets = (browser: FakeBrowser) =>
  browser.called("Target.closeTarget").map((c) => c.params.targetId);

/** A person's socket, as the view page opens it. */
async function person(
  base: string,
  targetId: string,
  headers = { Host: host, Origin: origin },
) {
  const messages: (
    | ServerMessage
    | { frame: ReturnType<typeof decodeFrame> }
  )[] = [];
  const socket = new WebSocket(
    `${base.replace("http", "ws")}/t/${targetId}/live`,
    {
      // Bun's client sends these as given, as the gateway forwards them.
      headers,
    } as unknown as string[],
  );
  socket.binaryType = "arraybuffer";
  socket.addEventListener("message", (event) => {
    if (typeof event.data === "string")
      messages.push(JSON.parse(event.data) as ServerMessage);
    else messages.push({ frame: decodeFrame(event.data as ArrayBuffer) });
  });
  const closed = new Promise<void>((resolve) =>
    socket.addEventListener("close", () => resolve()),
  );
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("socket error")));
  });
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message));
  const of = <K extends ServerMessage["t"]>(t: K) =>
    messages.filter(
      (m): m is Extract<ServerMessage, { t: K }> => "t" in m && m.t === t,
    );
  return { socket, messages, send, of, closed };
}

const tab = (n: number, extra: Partial<Target> = {}): Target => ({
  targetId: id(n),
  url: "https://example.com/",
  title: "Example",
  ...extra,
});

// ---- Admission (F39 point 8) -------------------------------------------------

test("every request must name the view's host; sockets and changes must come from its origin", () => {
  const ask = (
    method: string,
    path: string,
    headers: {
      host?: string | null;
      origin?: string | null;
      upgrade?: boolean;
    },
  ) =>
    classifyRequest(
      {
        method,
        url: `http://127.0.0.1:4848${path}`,
        host: headers.host === undefined ? host : headers.host,
        origin: headers.origin ?? null,
        upgrade: headers.upgrade ?? false,
      },
      origin,
      4848,
    );
  const live = `/t/${id(1)}/live`;
  expect(ask("GET", "/", {})).toEqual({ kind: "page" });
  expect(ask("GET", `/t/${id(1)}`, {})).toEqual({ kind: "page" });
  expect(ask("GET", "/assets/view.js", {})).toEqual({ kind: "script" });
  expect(ask("GET", "/", { host: "evil.example" }).kind).toBe("refused");
  // DNS rebinding names another host.
  expect(
    ask("GET", live, { host: "127.0.0.1:4848", upgrade: true, origin }),
  ).toEqual({
    kind: "refused",
    status: 421,
    error: "wrong-host",
  });
  expect(ask("GET", live, { upgrade: true, origin })).toEqual({
    kind: "live",
    targetId: id(1),
  });
  // Another app of the same site is same-site but not this origin.
  for (const other of [
    null,
    "https://t3code.pilot.example.lazurio.io",
    "https://browser.other.example.lazurio.io",
  ])
    expect(ask("GET", live, { upgrade: true, origin: other })).toEqual({
      kind: "refused",
      status: 403,
      error: "wrong-origin",
    });
  expect(ask("POST", "/api/tabs", { origin })).toEqual({ kind: "create" });
  expect(
    ask("POST", "/api/tabs", { origin: "https://evil.example" }).kind,
  ).toBe("refused");
  expect(ask("GET", "/api/tabs", { origin }).kind).toBe("refused");
  expect(ask("POST", `/t/${id(1)}/files`, {}).kind).toBe("refused");
  expect(ask("POST", "/", { origin }).kind).toBe("refused");
  expect(ask("GET", "/json/version", {}).kind).toBe("refused");
  // Doctor asks the health on loopback.
  expect(ask("GET", "/.lazurio/health", { host: "127.0.0.1:4848" })).toEqual({
    kind: "health",
  });
  expect(ask("GET", "/.lazurio/health", { host: "evil.example" }).kind).toBe(
    "refused",
  );
});

test("the view routes /t/<id>, its /live and its /files by the path alone: the id in either case, named in upper case (decision F50, C1)", () => {
  const ask = (method: string, path: string, upgrade = false) =>
    classifyRequest(
      {
        method,
        url: `http://127.0.0.1:4848${path}`,
        host,
        origin,
        upgrade,
      },
      origin,
      4848,
    );
  const tab = id(0xabcdef);
  for (const named of [tab, tab.toLowerCase()]) {
    expect(ask("GET", `/t/${named}`)).toEqual({ kind: "page" });
    expect(ask("GET", `/t/${named}/live`, true)).toEqual({
      kind: "live",
      targetId: tab,
    });
    expect(ask("POST", `/t/${named}/files`)).toEqual({
      kind: "files",
      targetId: tab,
    });
  }
  // The query is not part of the path: the page is served all the same.
  expect(ask("GET", `/t/${tab}?from=link`)).toEqual({ kind: "page" });
  // Any other path names no tab.
  for (const path of [
    `/T/${tab}`,
    `/t/${tab}/`,
    `/t/${tab.slice(1)}`,
    `/t/${"g".repeat(32)}`,
  ])
    expect(ask("GET", path)).toEqual({
      kind: "refused",
      status: 404,
      error: "not-found",
    });
});

test("only the Environment's own origins may frame the view", () => {
  expect(frameAncestors(origin)).toBe(
    "'self' https://*.pilot.example.lazurio.io",
  );
  expect(frameAncestors("https://browser.someone.lazurio.io")).toBe(
    "'self' https://*.someone.lazurio.io",
  );
  expect(frameAncestors("http://localhost:4848")).toBe("'self'");
  const csp = pageHeaders(origin)["content-security-policy"] ?? "";
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain(`connect-src 'self' wss://${host}`);
  expect(csp).toContain(
    "frame-ancestors 'self' https://*.pilot.example.lazurio.io",
  );
});

// Root decision 0191, addendum of 2026-10-09: T3 Code or the Launchpad of
// another Environment may frame the view when it asks for the page; any other
// page may not, and the gateway's sign-in still decides who sees it.
test("a requesting T3 Code or Launchpad of another Environment may frame the view, nothing else", () => {
  const siblings = "'self' https://*.pilot.example.lazurio.io";
  for (const referer of [
    "https://t3code.someone.lazurio.io/abc/def",
    "https://launchpad.jana.acme.lazurio.io/",
  ])
    expect(frameAncestors(origin, referer)).toBe(
      `${siblings} ${new URL(referer).origin}`,
    );
  for (const referer of [
    undefined,
    null,
    "",
    "not an address",
    "https://evil.someone.lazurio.io/",
    "https://app.jana.acme.lazurio.io/",
    "http://t3code.someone.lazurio.io/",
    "https://t3code.someone.lazurio.io:8443/",
    "https://t3code.lazurio.io.evil.example/",
    "https://t3code.evil.example/",
    // An app of this Environment is a sibling already.
    "https://t3code.pilot.example.lazurio.io/",
  ])
    expect(frameAncestors(origin, referer)).toBe(siblings);
  expect(appShellOrigin("https://T3CODE.Someone.lazurio.io/x")).toBe(
    "https://t3code.someone.lazurio.io",
  );
  expect(
    pageHeaders(origin, "https://t3code.someone.lazurio.io/")[
      "content-security-policy"
    ],
  ).toContain(`frame-ancestors ${siblings} https://t3code.someone.lazurio.io`);
});

// F39's addendum of 2026-10-12: the view names its Environment as the shell
// does, never from its own address. Its page carries the identity the
// service reads (the Environment's own shell document) as data the script
// reads back, and the shell's `<lazurio-environment>` draws it.
const embedded = (html: string) =>
  parseEmbeddedIdentity(
    new RegExp(
      `<script type="application/json" id="${viewIdentityElementId}">([^<]*)</script>`,
    ).exec(html)?.[1],
  );

test("the page carries the identity the service reads, for the shell's element; none without one", async () => {
  const work: EnvironmentIdentity = {
    id: "pilot.example",
    name: "Pracovní",
    who: "@jana",
    glyph: {
      kind: "avatar",
      organization: "Example Works",
      avatar: "https://avatars.githubusercontent.com/u/4242?v=4",
      initials: "EW",
    },
  };
  let reads = 0;
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, {
    identity: async () => {
      reads += 1;
      return work;
    },
  });
  for (const path of ["/", `/t/${id(1)}`]) {
    const page = await fetch(`${base}${path}`, { headers: { Host: host } });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain(
      '<lazurio-environment id="environment" class="environment" hidden></lazurio-environment>',
    );
    expect(embedded(html)).toEqual(work);
    // The data comes before the script that reads it, and the hostname rule
    // of the addendum of 2026-10-09 names nothing.
    expect(html.indexOf(viewIdentityElementId)).toBeLessThan(
      html.indexOf("/assets/view.js"),
    );
    expect(html).not.toContain("pilot ·");
    expect(html).not.toContain("github.com/example.png");
  }
  expect(reads).toBe(2);
});

test("a page without an identity to give, or whose read fails, names none and still loads", async () => {
  const browser = new FakeBrowser([tab(1)]);
  for (const identity of [
    undefined,
    async () => null,
    async () => {
      throw new Error("the Folder cannot be read");
    },
  ]) {
    const { base } = await serve(browser, { identity });
    const page = await fetch(`${base}/t/${id(1)}`, { headers: { Host: host } });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('<lazurio-environment id="environment"');
    expect(html).not.toContain(viewIdentityElementId);
    await service?.stop();
    service = undefined;
  }
});

test("the page names the app that asks for it as the one that may frame it, end to end", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const asked = await fetch(`${base}/t/${id(1)}`, {
    headers: { Host: host, Referer: "https://t3code.someone.lazurio.io/" },
  });
  expect(asked.headers.get("content-security-policy")).toContain(
    "frame-ancestors 'self' https://*.pilot.example.lazurio.io https://t3code.someone.lazurio.io",
  );
  const other = await fetch(`${base}/t/${id(1)}`, {
    headers: { Host: host, Referer: "https://evil.someone.lazurio.io/" },
  });
  const otherPolicy = other.headers.get("content-security-policy") ?? "";
  expect(otherPolicy).toEndWith(
    "frame-ancestors 'self' https://*.pilot.example.lazurio.io",
  );
  expect(otherPolicy).not.toContain("evil");
});

// F39's addendum of 2026-10-13: the view's bar is the only toolbar above a
// remote tab in every app. It ends with Kvalita obrazu, a menu button with
// two choices, and Otevřít samostatně, which the script shows only inside an
// app's frame. The script names them in the person's language (both
// languages in `environment-browser-view-client.test.ts`); all behaviour is
// the script's, as the page's policy allows no inline script.
test("the bar ends with Kvalita obrazu and, hidden until the view is framed, Otevřít samostatně", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  for (const path of ["/", `/t/${id(1)}`]) {
    const page = await fetch(`${base}${path}`, { headers: { Host: host } });
    const bar: string[] = [];
    const byId = new Map<string, Record<string, string>>();
    const items: Record<string, string>[] = [];
    const scripts: Record<string, string>[] = [];
    const attributes = (element: { attributes: Iterable<[string, string]> }) =>
      Object.fromEntries(element.attributes);
    await new HTMLRewriter()
      .on("header.bar > *", {
        element(element) {
          bar.push(element.getAttribute("id") ?? element.tagName);
        },
      })
      .on("[id]", {
        element(element) {
          byId.set(element.getAttribute("id") ?? "", attributes(element));
        },
      })
      .on('#picture-menu [role="menuitemradio"]', {
        element(element) {
          items.push(attributes(element));
        },
      })
      .on("script", {
        element(element) {
          scripts.push(attributes(element));
        },
      })
      .transform(page)
      .text();
    expect(bar).toEqual([
      "environment",
      "back",
      "forward",
      "reload",
      "address",
      "picture-box",
      "alone",
    ]);
    expect(byId.get("picture")).toEqual({
      id: "picture",
      class: "tool",
      type: "button",
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      "aria-controls": "picture-menu",
      "data-picture": "standard",
    });
    expect(byId.get("picture-menu")).toEqual({
      id: "picture-menu",
      class: "menu",
      role: "menu",
      hidden: "",
    });
    // Each choice is named by its label; Data saver's hint describes it.
    expect(items).toEqual([
      {
        class: "menu-item",
        type: "button",
        role: "menuitemradio",
        "aria-checked": "true",
        "data-picture": "standard",
        tabindex: "-1",
        "aria-labelledby": "picture-standard",
      },
      {
        class: "menu-item",
        type: "button",
        role: "menuitemradio",
        "aria-checked": "false",
        "data-picture": "saver",
        tabindex: "-1",
        "aria-labelledby": "picture-saver",
        "aria-describedby": "picture-saver-hint",
      },
    ]);
    for (const part of [
      "picture-standard",
      "picture-saver",
      "picture-saver-hint",
    ])
      expect(byId.has(part)).toBe(true);
    // Hidden and disabled until the script finds an app's frame and a tab.
    expect(byId.get("alone")).toEqual({
      id: "alone",
      class: "tool",
      type: "button",
      hidden: "",
      disabled: "",
    });
    expect(
      scripts.every(
        (script) =>
          script.src === "/assets/view.js" ||
          script.type === "application/json",
      ),
    ).toBe(true);
  }
});

test("the service refuses another host and a socket from another origin end to end", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const wrongHost = await fetch(`${base}/`, {
    headers: { Host: "evil.example" },
  });
  expect(wrongHost.status).toBe(421);
  const page = await fetch(`${base}/t/${id(1)}`, { headers: { Host: host } });
  expect(page.status).toBe(200);
  expect(page.headers.get("content-security-policy")).toContain(
    "frame-ancestors",
  );
  const health = await fetch(`${base}/.lazurio/health`);
  expect(await health.json()).toEqual({
    ok: true,
    browser: "connected",
    github: null,
  });
  await expect(
    person(base, id(1), {
      Host: host,
      Origin: "https://t3code.pilot.example.lazurio.io",
    }),
  ).rejects.toThrow();
});

// ---- Tabs (F39 points 1 and 2) -----------------------------------------------

test("a person's new tab is a new window of the default context at the person's size", async () => {
  const browser = new FakeBrowser();
  const { base } = await serve(browser);
  const created = await fetch(`${base}/api/tabs`, {
    method: "POST",
    headers: { Host: host, Origin: origin, "content-type": "application/json" },
    body: JSON.stringify({ width: 900, height: 600, dpr: 2 }),
  });
  expect(created.status).toBe(201);
  const body = (await created.json()) as { id: string; view: string };
  expect(body.view).toBe(`/t/${body.id}`);
  expect(browser.called("Target.createTarget")[0]?.params).toEqual({
    url: "about:blank",
    newWindow: true,
    width: 900,
    height: 600,
  });
  expect(service?.hub.hasTab(body.id)).toBe(true);
});

test("a viewer gets the tab's state, frames at its size, and Chrome is acked", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  expect(view.of("browser")[0]).toEqual({ t: "browser", state: "connected" });
  view.send({ t: "hello", width: 700, height: 500, dpr: 2, resize: true });
  await until(() => browser.called("Page.startScreencast").length > 0);
  expect(browser.called("Page.startScreencast")[0]?.params).toMatchObject({
    format: "jpeg",
    maxWidth: 1400,
    maxHeight: 1000,
  });
  browser.emit(
    "Page.screencastFrame",
    {
      data: jpeg.toString("base64"),
      sessionId: 5,
      metadata: {
        deviceWidth: 700,
        deviceHeight: 500,
        offsetTop: 0,
        pageScaleFactor: 1,
      },
    },
    `S-${id(1)}`,
  );
  await until(() => browser.called("Page.screencastFrameAck").length > 0);
  expect(browser.called("Page.screencastFrameAck")[0]?.params).toEqual({
    sessionId: 5,
  });
  const frames = () =>
    view.messages.flatMap((m) => ("frame" in m && m.frame ? [m.frame] : []));
  // The frame reaches the person after Chrome is acked.
  await until(() => frames().some((f) => f.header.deviceWidth === 700));
  const last = frames().at(-1);
  // Numbered in its tab, for the page's acknowledgements (F39's addendum of
  // 2026-10-13): the first screenshot was the tab's first frame.
  expect(last?.header).toEqual({
    width: 3,
    height: 2,
    deviceWidth: 700,
    deviceHeight: 500,
    offsetTop: 0,
    pageScaleFactor: 1,
    seq: 2,
  });
  // F39 point 3: the window takes the person's page area plus Chrome's bars.
  await until(() => browser.called("Browser.setWindowBounds").length > 0);
  expect(browser.called("Browser.setWindowBounds")[0]?.params).toEqual({
    windowId: 7,
    bounds: { width: 700, height: 585 },
  });
  // Every page has its dialogs and file choosers kept in the view.
  expect(
    browser
      .called("Page.setInterceptFileChooserDialog")
      .map((c) => c.sessionId),
  ).toContain(`S-${id(1)}`);
  view.socket.close();
});

test("the title and icon come from the page itself, since Chrome reports a target's title only as its address", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/", title: "example.com/" }),
  ]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() =>
    view.of("info").some((m) => m.title === "Stránka z dokumentu"),
  );
  expect(view.of("info").at(-1)).toMatchObject({
    url: "https://example.com/",
    title: "Stránka z dokumentu",
    favicon: "https://example.com/favicon.ico",
    canGoBack: true,
    canGoForward: true,
  });
  // A later change of the page's title follows while someone views it.
  browser.pageTitle = "(1) Nová zpráva";
  await until(
    () => view.of("info").some((m) => m.title === "(1) Nová zpráva"),
    4_000,
  );
  view.socket.close();
});

// ---- Input (F39 points 5 and 6) ----------------------------------------------

test("keys keep their codes, paste inserts text, the mouse lands where it was sent", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  view.send({
    t: "key",
    type: "keyDown",
    key: ".",
    code: "Period",
    keyCode: 190,
    text: ".",
    modifiers: 0,
    location: 0,
    repeat: false,
  });
  view.send({
    t: "key",
    type: "keyDown",
    key: "a",
    code: "KeyA",
    keyCode: 65,
    modifiers: 2,
    location: 0,
    repeat: false,
  });
  view.send({ t: "text", text: "heslo z mé schránky" });
  view.send({
    t: "mouse",
    type: "mousePressed",
    x: 120.5,
    y: 80,
    button: "left",
    buttons: 1,
    clickCount: 1,
    modifiers: 0,
  });
  await until(() => browser.called("Input.dispatchMouseEvent").length > 0);
  const keys = browser.called("Input.dispatchKeyEvent").map((c) => c.params);
  expect(keys[0]).toMatchObject({
    type: "keyDown",
    key: ".",
    code: "Period",
    windowsVirtualKeyCode: 190,
    text: ".",
  });
  expect(keys[1]).toMatchObject({ type: "rawKeyDown", key: "a", modifiers: 2 });
  expect(keys[1]?.text).toBeUndefined();
  expect(browser.called("Input.insertText")[0]?.params).toEqual({
    text: "heslo z mé schránky",
  });
  expect(browser.called("Input.dispatchMouseEvent")[0]?.params).toMatchObject({
    type: "mousePressed",
    x: 120.5,
    y: 80,
    button: "left",
  });
  // Co-control (F39 point 5): nothing locks the agent out.
  expect(
    browser.calls.some((c) => /lock|Emulation.setTouch/.test(c.method)),
  ).toBe(false);
  view.socket.close();
});

test("the address bar navigates only to web addresses", async () => {
  expect(navigableAddress("https://example.com/a")).toBe(
    "https://example.com/a",
  );
  expect(navigableAddress("about:blank")).toBe("about:blank");
  expect(navigableAddress("javascript:alert(1)")).toBeNull();
  expect(navigableAddress("file:///etc/passwd")).toBeNull();
  expect(navigableAddress("chrome://settings")).toBeNull();
  // Never an address on the view host of an Environment browser: no view
  // inside the Environment browser (F50 point 2).
  const viewHost = `https://browser.vm-02.example.lazurio.io/t/${id(2)}`;
  expect(navigableAddress(viewHost)).toBeNull();
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  view.send({ t: "goto", url: "javascript:alert(1)" });
  view.send({ t: "goto", url: viewHost });
  view.send({ t: "goto", url: "https://example.org/" });
  view.send({ t: "nav", action: "back" });
  await until(() => browser.called("Page.navigateToHistoryEntry").length > 0);
  expect(browser.called("Page.navigate").map((c) => c.params.url)).toEqual([
    "https://example.org/",
  ]);
  expect(browser.called("Page.navigateToHistoryEntry")[0]?.params).toEqual({
    entryId: 1,
  });
  view.socket.close();
});

test("the remote selection reaches the person for copy and cut, read when it may have changed", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.selection = "zkopírovaný text";
  // A drag that ends selects; the release is when the selection is read.
  view.send({
    t: "mouse",
    type: "mouseReleased",
    x: 10,
    y: 10,
    button: "left",
    buttons: 0,
    clickCount: 1,
    modifiers: 0,
  });
  await until(() => view.of("selection").length > 0);
  expect(view.of("selection")[0]).toEqual({
    t: "selection",
    text: "zkopírovaný text",
  });
  // Ctrl (or ⌘) pressed, just before a copy, reads it again.
  browser.selection = "jiný výběr";
  view.send({
    t: "key",
    type: "keyDown",
    key: "Control",
    code: "ControlLeft",
    keyCode: 17,
    modifiers: 2,
    location: 1,
    repeat: false,
  });
  await until(() =>
    view.of("selection").some((message) => message.text === "jiný výběr"),
  );
  // A navigation clears it: a copy must not take the old page's text.
  browser.emit(
    "Page.frameNavigated",
    { frame: { id: `F-S-${id(1)}`, url: "https://example.org/" } },
    `S-${id(1)}`,
  );
  await until(() => view.of("selection").at(-1)?.text === "");
  // Read in the view's isolated world; the Runtime domain is never enabled,
  // which pages could detect as automation.
  expect(browser.called("Page.createIsolatedWorld")[0]?.params).toMatchObject({
    worldName: "lazurio-view",
  });
  expect(browser.called("Runtime.enable")).toHaveLength(0);
  expect(browser.called("Runtime.addBinding")).toHaveLength(0);
  view.socket.close();
});

test("a selection read that a navigation overtook is dropped: a copy never takes the previous document's text", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.selection = "OLD-DOCUMENT-SECRET";
  let open = () => {};
  browser.gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  view.send({
    t: "mouse",
    type: "mouseReleased",
    x: 10,
    y: 10,
    button: "left",
    buttons: 0,
    clickCount: 1,
    modifiers: 0,
  });
  await until(() =>
    browser.calls.some((c) => c.method === "Page.createIsolatedWorld"),
  );
  await settle(80);
  // The page navigates while the read is still out; then the old answer
  // comes back.
  browser.emit(
    "Page.frameNavigated",
    { frame: { id: `F-S-${id(1)}`, url: "https://example.org/next" } },
    `S-${id(1)}`,
  );
  await settle(30);
  browser.gate = null;
  open();
  await settle(150);
  expect(
    view.of("selection").some((m) => m.text === "OLD-DOCUMENT-SECRET"),
  ).toBe(false);
  view.socket.close();
});

// ---- Pop-ups and new tabs (F39 point 4) --------------------------------------

test("a page that can reach its opener is a pop-up; one that cannot is a new tab", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.created(
    tab(2, {
      url: "https://accounts.google.com/o/oauth2",
      openerId: id(1),
      canAccessOpener: true,
    }),
  );
  browser.created(
    tab(3, {
      url: "https://example.com/doc",
      openerId: id(1),
      canAccessOpener: false,
    }),
  );
  browser.created(tab(4, { openerId: id(9), canAccessOpener: true }));
  await until(
    () => view.of("popup").length > 0 && view.of("new-tab").length > 0,
  );
  expect(view.of("popup")).toEqual([
    { t: "popup", id: id(2), url: "https://accounts.google.com/o/oauth2" },
  ]);
  expect(view.of("new-tab")).toEqual([
    { t: "new-tab", id: id(3), url: "https://example.com/doc" },
  ]);
  view.socket.close();
});

// ---- The hand-off to the person's own browser (#504) --------------------------

// F39's addendum of 2026-10-18: the browser's policy (Machines) blocks the
// pages of a person's Lazurio account, and Chrome commits an error page that
// names the failed navigation's loader. Only that failure, by its DevTools
// error text, is offered to the viewer's own browser; the view never opens it
// inside. The event shapes are Chrome 155's (scripts/proof-browser-loopback-entry.ts).
test("a navigation the browser's policy blocks is offered to the viewer's own browser, never opened inside; other failures are not", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const session = `S-${id(1)}`;
  // Nobody views the tab: the Network domain stays off.
  await until(() => browser.called("Page.enable").length > 0);
  expect(browser.called("Network.enable")).toEqual([]);
  const view = await person(base, id(1));
  await until(() => browser.called("Network.enable").length > 0);
  // Nothing of the pages' bodies is kept for it.
  expect(browser.called("Network.enable")).toEqual([
    {
      method: "Network.enable",
      params: {
        maxTotalBufferSize: 0,
        maxResourceBufferSize: 0,
        maxPostDataSize: 0,
      },
      sessionId: session,
    },
  ]);
  const failAndCommit = (loader: string, url: string, errorText: string) => {
    browser.emit(
      "Network.loadingFailed",
      { requestId: loader, type: "Document", errorText, canceled: false },
      session,
    );
    browser.emit(
      "Page.frameNavigated",
      {
        frame: {
          id: `F-${session}`,
          loaderId: loader,
          url: "chrome-error://chromewebdata/",
          unreachableUrl: url,
        },
        type: "Navigation",
      },
      session,
    );
  };
  // A refused connection, a blocked image and a blocked subframe: nothing.
  failAndCommit("L1", "https://example.com/", "net::ERR_CONNECTION_REFUSED");
  browser.emit(
    "Network.loadingFailed",
    {
      requestId: "R2",
      type: "Image",
      errorText: "net::ERR_BLOCKED_BY_ADMINISTRATOR",
    },
    session,
  );
  browser.emit(
    "Page.frameNavigated",
    {
      frame: {
        id: "child",
        parentId: `F-${session}`,
        loaderId: "R2",
        url: "chrome-error://chromewebdata/",
        unreachableUrl: "https://dashboard.lazurio.ai/embed",
      },
    },
    session,
  );
  // An error page whose loader no blocked request names: nothing.
  browser.emit(
    "Page.frameNavigated",
    {
      frame: {
        id: `F-${session}`,
        loaderId: "L9",
        url: "chrome-error://chromewebdata/",
        unreachableUrl: "https://auth.lazurio.ai/",
      },
    },
    session,
  );
  // The sign-in service, blocked: handed off, exactly once.
  failAndCommit(
    "L3",
    "https://auth.lazurio.ai/realms/lazurio/account",
    "net::ERR_BLOCKED_BY_ADMINISTRATOR",
  );
  await until(() => view.of("hand-off").length > 0);
  await settle();
  expect(view.of("hand-off")).toEqual([
    { t: "hand-off", url: "https://auth.lazurio.ai/realms/lazurio/account" },
  ]);
  // Blocked with credentials in the address: C18 offers no such address,
  // but a page of C20 is still handed off, without them (Pablo's review of
  // #1262); a blocked page outside C20 with credentials stays as C18 says.
  failAndCommit(
    "L4",
    "https://user:secret@Dashboard.lazurio.ai/x",
    "net::ERR_BLOCKED_BY_ADMINISTRATOR",
  );
  failAndCommit(
    "L5",
    "https://user:secret@github.com/login",
    "net::ERR_BLOCKED_BY_ADMINISTRATOR",
  );
  await until(() => view.of("hand-off").length > 1);
  await settle();
  expect(view.of("hand-off")).toEqual([
    { t: "hand-off", url: "https://auth.lazurio.ai/realms/lazurio/account" },
    { t: "hand-off", url: "https://dashboard.lazurio.ai/x" },
  ]);
  // The hub navigated nowhere for it.
  expect(browser.called("Page.navigate")).toEqual([]);
  expect(browser.called("Target.createTarget")).toEqual([]);
  // Once nobody views the tab, the Network domain goes off again.
  view.socket.close();
  await until(() => browser.called("Network.disable").length > 0);
});

// F39's addendum of 2026-11-25 (C20, Machines#1589): without the policy a page
// that only the person's own browser opens still loads, the local entry's
// "Otevřete to ve svém prohlížeči" or the page itself. The hub offers it to
// the viewer's own browser as C18 does, without credentials, and takes the
// tab back to the latest entry before it that is no such page, or to
// about:blank. The view's origin names this Environment (`pilot.example`).
test("without the policy, a page only the person's own browser opens is handed off and the tab goes back", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const session = `S-${id(1)}`;
  const view = await person(base, id(1));
  await until(() => browser.called("Network.enable").length > 0);
  const commit = (url: string, parentId?: string) =>
    browser.emit(
      "Page.frameNavigated",
      {
        frame: {
          id: parentId === undefined ? `F-${session}` : "child",
          ...(parentId === undefined ? {} : { parentId }),
          loaderId: `L-${url}`,
          url,
        },
        type: "Navigation",
      },
      session,
    );
  const launchpad =
    "https://launchpad.pilot.example.lazurio.io/integrations/app/neon";
  // This Environment's module, another web and a subframe on the Launchpad:
  // nothing, and the hub navigates nowhere.
  commit("https://forecast.pilot.example.lazurio.io/");
  commit("https://example.com/");
  commit(launchpad, `F-${session}`);
  await settle();
  expect(view.of("hand-off")).toEqual([]);
  expect(browser.called("Page.navigateToHistoryEntry")).toEqual([]);
  // The Launchpad after the module and the Dashboard: handed off once, and
  // back past the Dashboard to the module.
  browser.history = {
    currentIndex: 2,
    entries: [
      { id: 11, url: "https://forecast.pilot.example.lazurio.io/" },
      { id: 12, url: "https://dashboard.lazurio.ai/" },
      { id: 13, url: launchpad },
    ],
  };
  commit(launchpad);
  await until(() => browser.called("Page.navigateToHistoryEntry").length > 0);
  expect(view.of("hand-off")).toEqual([{ t: "hand-off", url: launchpad }]);
  expect(browser.called("Page.navigateToHistoryEntry")).toEqual([
    {
      method: "Page.navigateToHistoryEntry",
      params: { entryId: 11 },
      sessionId: session,
    },
  ]);
  // The Dashboard with credentials in the address, with no history before
  // it: handed off without them, and the tab goes to about:blank.
  browser.history = {
    currentIndex: 0,
    entries: [{ id: 21, url: "https://dashboard.lazurio.ai/x" }],
  };
  commit("https://user:secret@Dashboard.lazurio.ai/x");
  await until(() => browser.called("Page.navigate").length > 0);
  expect(view.of("hand-off")).toEqual([
    { t: "hand-off", url: launchpad },
    { t: "hand-off", url: "https://dashboard.lazurio.ai/x" },
  ]);
  expect(browser.called("Page.navigate")).toEqual([
    {
      method: "Page.navigate",
      params: { url: "about:blank" },
      sessionId: session,
    },
  ]);
  // Back on the module: nothing more.
  commit("https://forecast.pilot.example.lazurio.io/");
  await settle();
  expect(view.of("hand-off")).toHaveLength(2);
  expect(browser.called("Page.navigate")).toHaveLength(1);
  expect(browser.called("Page.navigateToHistoryEntry")).toHaveLength(1);
  // While the commit swaps the page's process Chrome answers "Not attached
  // to an active page": asked again, the tab still goes back.
  browser.historyFailures = 2;
  browser.history = {
    currentIndex: 1,
    entries: [
      { id: 31, url: "https://forecast.pilot.example.lazurio.io/" },
      { id: 32, url: "https://pilot.example.lazurio.io/oauth2/sign_in" },
    ],
  };
  commit("https://pilot.example.lazurio.io/oauth2/sign_in");
  await until(() => browser.called("Page.navigateToHistoryEntry").length > 1);
  expect(browser.called("Page.navigateToHistoryEntry").at(-1)?.params).toEqual({
    entryId: 31,
  });
  // A tab that went on before the hub could take it back keeps its page.
  browser.history = {
    currentIndex: 1,
    entries: [
      { id: 41, url: "https://launchpad.pilot.example.lazurio.io/" },
      { id: 42, url: "https://forecast.pilot.example.lazurio.io/" },
    ],
  };
  commit("https://launchpad.pilot.example.lazurio.io/");
  await until(() => view.of("hand-off").length > 3);
  await settle();
  expect(browser.called("Page.navigateToHistoryEntry")).toHaveLength(2);
  expect(browser.called("Page.navigate")).toHaveLength(1);
});

// #504: the view sweeps the browser's cookies each time it reaches it, before
// it is ready, and its health says whom the kept GitHub sign-in names. A
// sweep that fails is logged and the view still serves.
test("the view sweeps Lazurio sessions at every connection to the browser and says whom GitHub's sign-in names", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const sweeps: number[] = [];
  let fail = false;
  const { base, logs } = await serve(browser, {
    reconnectMs: 10,
    sweepCookies: async (cdp) => {
      sweeps.push(browser.connections);
      if (fail) throw new Error("Storage.getCookies: timed out");
      await cdp.send("Storage.getCookies", {});
      return { removed: 2, remaining: 0, github: "octocat" };
    },
  });
  expect(sweeps).toEqual([1]);
  expect(browser.called("Storage.getCookies")).toHaveLength(1);
  expect(logs).toContain(
    "removed 2 Lazurio session cookie(s) from the browser",
  );
  const health = await loopback(base, "/.lazurio/health");
  expect(health).toEqual({
    status: 200,
    body: { ok: true, browser: "connected", github: "octocat" },
  });
  // A restarted browser is swept again; a failed sweep is a log line.
  fail = true;
  browser.drop();
  await until(() => sweeps.length === 2 && service?.hub.ready === true);
  expect(logs.some((line) => line.startsWith("cookie sweep failed:"))).toBe(
    true,
  );
});

// ---- Nothing outside the page blocks the view (F39 point 7) ------------------

test("a page's dialog is answered from the view", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.emit(
    "Page.javascriptDialogOpening",
    { type: "prompt", message: "Jméno?", defaultPrompt: "Matěj" },
    `S-${id(1)}`,
  );
  await until(() => view.of("dialog").length > 0);
  expect(view.of("dialog")[0]).toEqual({
    t: "dialog",
    kind: "prompt",
    message: "Jméno?",
    defaultPrompt: "Matěj",
  });
  view.send({ t: "dialog", accept: true, text: "Anička" });
  await until(() => browser.called("Page.handleJavaScriptDialog").length > 0);
  expect(browser.called("Page.handleJavaScriptDialog")[0]?.params).toEqual({
    accept: true,
    promptText: "Anička",
  });
  view.socket.close();
});

test("a file chooser is answered with the person's files; without a viewer it is dropped", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const { base, logs } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.emit(
    "Page.fileChooserOpened",
    { frameId: "F", mode: "selectSingle", backendNodeId: 42 },
    `S-${id(1)}`,
  );
  await until(() => view.of("files").length > 0);
  const { token, multiple } = view.of("files")[0] as {
    token: string;
    multiple: boolean;
  };
  expect(multiple).toBe(false);
  const form = new FormData();
  form.append("file", new File(["obsah faktury"], "faktura ../x.pdf"));
  const refused = await fetch(`${base}/t/${id(1)}/files?token=${token}`, {
    method: "POST",
    headers: { Host: host },
    body: form,
  });
  expect(refused.status).toBe(403);
  const uploaded = await fetch(`${base}/t/${id(1)}/files?token=${token}`, {
    method: "POST",
    headers: { Host: host, Origin: origin },
    body: form,
  });
  expect(uploaded.status).toBe(204);
  const set = browser.called("DOM.setFileInputFiles")[0];
  if (set === undefined) throw new Error("no setFileInputFiles");
  expect(set.params.backendNodeId).toBe(42);
  const [path] = set.params.files as string[];
  // The path separators go, so a name cannot leave the upload's own folder;
  // the rest of the name stays the person's (#973).
  expect(path?.endsWith("/0/faktura ..x.pdf")).toBe(true);
  expect(path?.startsWith(join(root ?? "", "uploads"))).toBe(true);
  expect(await readFile(path as string, "utf8")).toBe("obsah faktury");
  await until(() => view.of("files-closed").length > 0);
  // The token is single-use.
  const again = await fetch(`${base}/t/${id(1)}/files?token=${token}`, {
    method: "POST",
    headers: { Host: host, Origin: origin },
    body: form,
  });
  expect(again.status).toBe(409);
  browser.emit(
    "Page.fileChooserOpened",
    { frameId: "F", mode: "selectSingle", backendNodeId: 43 },
    `S-${id(2)}`,
  );
  await settle();
  expect(
    logs.some((line) => line.includes("file chooser") && line.includes(id(2))),
  ).toBe(true);
  view.socket.close();
});

// ---- A tab the running Chat controls (F39's addendum of 2026-12-29) -------------

const chatServer: ServerProcess = { pid: 4_711, start: 8_123_456 };
/** The holds of a Chat with these tabs, the last ones not taken over yet. */
const chatHolds = (tabs: string[], free: string[] = []): HoldsState => ({
  holders: { [chatStrip]: tabs },
  servers: { [chatStrip]: { server: chatServer, free } },
});

type Acting = Exclude<
  ClientMessage["t"],
  "hello" | "size" | "picture" | "visible" | "ack"
>;
const point = {
  x: 120,
  y: 80,
  button: "left",
  buttons: 1,
  clickCount: 1,
  modifiers: 0,
} as const;
const letter = {
  t: "key",
  key: "a",
  code: "KeyA",
  keyCode: 65,
  modifiers: 0,
  location: 0,
  repeat: false,
} as const;
/** Everything a page can send that acts in its tab, and what each asks of the
 * browser. The type names every message of the protocol: one added later has
 * to come here, or be one that only watches. */
const acting: Readonly<
  Record<Acting, Readonly<{ sends: ClientMessage[]; asks: string[] }>>
> = {
  mouse: {
    sends: [
      { t: "mouse", type: "mousePressed", ...point },
      { t: "mouse", type: "mouseReleased", ...point, buttons: 0 },
      { t: "mouse", type: "mouseWheel", ...point, deltaX: 0, deltaY: 120 },
    ],
    asks: ["Input.dispatchMouseEvent"],
  },
  key: {
    sends: [
      { ...letter, type: "keyDown", text: "a" },
      { ...letter, type: "keyUp" },
    ],
    asks: ["Input.dispatchKeyEvent"],
  },
  text: {
    sends: [{ t: "text", text: "vložený text" }],
    asks: ["Input.insertText"],
  },
  touch: {
    sends: [
      {
        t: "touch",
        type: "touchStart",
        points: [{ id: 1, x: 9, y: 9 }],
        modifiers: 0,
      },
      { t: "touch", type: "touchEnd", points: [], modifiers: 0 },
    ],
    asks: ["Input.dispatchTouchEvent"],
  },
  nav: {
    sends: [
      { t: "nav", action: "back" },
      { t: "nav", action: "reload" },
      { t: "nav", action: "stop" },
    ],
    asks: ["Page.navigateToHistoryEntry", "Page.reload", "Page.stopLoading"],
  },
  goto: {
    sends: [{ t: "goto", url: "https://example.com/jinam" }],
    asks: ["Page.navigate"],
  },
  dialog: {
    sends: [{ t: "dialog", accept: true }],
    asks: ["Page.handleJavaScriptDialog"],
  },
  // Answers to what the view offered: without an offer they ask nothing.
  "files-cancel": { sends: [{ t: "files-cancel", token: "x" }], asks: [] },
  pick: { sends: [{ t: "pick", token: "x", index: 0 }], asks: [] },
  "pick-cancel": { sends: [{ t: "pick-cancel", token: "x" }], asks: [] },
  // Last: it ends the tab.
  close: { sends: [{ t: "close" }], asks: ["Target.closeTarget"] },
};
/** The window's size, which `hello` and `size` ask for. */
const sizes = "Browser.setWindowBounds";
/** What the hub may ask of the browser for a page that only watches. */
const pictureCalls = new Set([
  "Page.startScreencast",
  "Page.stopScreencast",
  "Page.screencastFrameAck",
  "Page.captureScreenshot",
  "Page.getNavigationHistory",
  "Runtime.evaluate",
  // Its own list of the browser's tabs.
  "Target.getTargets",
]);

/** A page that says its size and then sends everything it can, one kind after
 * another, and what the browser was asked meanwhile. */
async function everything(
  browser: FakeBrowser,
  view: Awaited<ReturnType<typeof person>>,
): Promise<string[]> {
  const from = browser.calls.length;
  view.send({ t: "hello", width: 700, height: 500, dpr: 1, resize: true });
  view.send({ t: "size", width: 640, height: 480, dpr: 1 });
  await until(() =>
    browser
      .called("Page.startScreencast")
      .some((call) => call.params.maxWidth === 640),
  );
  // Past the time a size waits before the window takes it.
  await settle(250);
  for (const { sends } of Object.values(acting))
    for (const message of sends) {
      view.send(message);
      await settle(10);
    }
  await settle(250);
  return browser.calls.slice(from).map((call) => call.method);
}

test("of a tab the running Chat controls a page gets the picture, and nothing it sends reaches the tab; once the Chat stopped, all of it does", async () => {
  let runs = true;
  const asked: ServerProcess[] = [];
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, {
    ...chatHolds([id(1)]),
    serverRuns: (server) => {
      asked.push(server);
      return runs;
    },
    controlEveryMs: 20,
  });
  // The page of an earlier release: it never heard of `control`.
  const old = await person(base, id(1));
  await until(() => old.of("info").length > 0);
  // First of all, so a page that knows it offers no input.
  expect(old.messages[0]).toEqual({ t: "control", by: "chat" });
  const refused = await everything(browser, old);
  expect(refused.filter((method) => !pictureCalls.has(method))).toEqual([]);
  expect(refused).toContain("Page.startScreencast");
  expect(browser.targets.has(id(1))).toBe(true);
  expect(asked[0]).toEqual(chatServer);
  // Nobody touched a file: the server's process is gone.
  runs = false;
  await until(() => old.of("control").length === 2);
  expect(old.of("control")[1]).toEqual({ t: "control", by: null });
  // The window takes the person's size with the first thing they do.
  expect(browser.called(sizes)).toEqual([]);
  old.send({ t: "text", text: "už zase" });
  await until(() => browser.called(sizes).length > 0);
  const taken = await everything(browser, old);
  for (const method of [
    sizes,
    ...Object.values(acting).flatMap(({ asks }) => asks),
  ])
    expect(taken).toContain(method);
  old.socket.close();
});

test("every message acts in the tab unless it only serves its picture", () => {
  const watches: ClientMessage[] = [
    { t: "hello", width: 700, height: 500, dpr: 1, resize: true },
    { t: "size", width: 700, height: 500, dpr: 1 },
    { t: "picture", picture: "saver" },
    { t: "visible", visible: true },
    { t: "ack", frame: 1 },
  ];
  expect(watches.filter((message) => !onlyWatches(message))).toEqual([]);
  expect(
    Object.values(acting)
      .flatMap(({ sends }) => sends)
      .filter(onlyWatches),
  ).toEqual([]);
});

test("a tab the Chat has not taken over yet, one of a Chat that names no server and one of another app stay the people's", async () => {
  const browser = new FakeBrowser([tab(1), tab(2), tab(3)]);
  const { base } = await serve(browser, {
    holders: {
      [chatStrip]: [id(1)],
      // A thread of T3 Code, whatever its file would say of a server.
      "t3-thread": [id(2)],
      launchpad: [id(2)],
    },
    servers: {
      [chatStrip]: { server: chatServer, free: [id(1)] },
      "t3-thread": { server: chatServer },
    },
    serverRuns: () => true,
    controlEveryMs: 20,
  });
  for (const n of [1, 2, 3]) {
    const view = await person(base, id(n));
    await until(() => view.of("info").length > 0);
    const from = browser.calls.length;
    view.send({ t: "text", text: `záložka ${n}` });
    view.send({ t: "hello", width: 700, height: 500, dpr: 1, resize: true });
    await until(() =>
      browser.calls.slice(from).some((call) => call.method === sizes),
    );
    expect(browser.called("Input.insertText").at(-1)).toMatchObject({
      params: { text: `záložka ${n}` },
      sessionId: `S-${id(n)}`,
    });
    expect(view.of("control")).toEqual([]);
    view.socket.close();
  }
});

test("a holder file of a Chat before this names no server: its tabs work as before", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, {
    holders: { [chatStrip]: [id(1)] },
    serverRuns: () => true,
    controlEveryMs: 20,
  });
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  view.send({ t: "text", text: "jako dřív" });
  await until(() => browser.called("Input.insertText").length > 0);
  expect(view.of("control")).toEqual([]);
  view.socket.close();
});

test("when the Chat takes a tab over, its viewers hear it at once, an open dialog comes again and what they had begun ends", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base, setHolds } = await serve(browser, {
    ...chatHolds([id(1)], [id(1)]),
    serverRuns: () => true,
    controlEveryMs: 20,
  });
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  expect(view.of("control")).toEqual([]);
  // A file chooser and a dialog the person may answer, and a size that waits.
  browser.emit(
    "Page.fileChooserOpened",
    { frameId: "F", mode: "selectSingle", backendNodeId: 42 },
    `S-${id(1)}`,
  );
  await until(() => view.of("files").length > 0);
  const token = String(view.of("files")[0]?.token);
  browser.emit(
    "Page.javascriptDialogOpening",
    { type: "confirm", message: "Opravdu?" },
    `S-${id(1)}`,
  );
  await until(() => view.of("dialog").length > 0);
  view.send({ t: "hello", width: 700, height: 500, dpr: 1, resize: true });
  await until(() => browser.called("Page.startScreencast").length > 0);
  setHolds(chatHolds([id(1)]));
  await until(() => view.of("control").length > 0);
  expect(view.of("control")).toEqual([{ t: "control", by: "chat" }]);
  expect(view.of("files-closed")).toEqual([{ t: "files-closed", token }]);
  // After the change, so a page shows it without its answers.
  await until(() => view.of("dialog").length === 2);
  const kinds = view.messages.map((m) => ("t" in m ? m.t : "frame"));
  expect(kinds.lastIndexOf("dialog")).toBeGreaterThan(
    kinds.lastIndexOf("control"),
  );
  view.send({ t: "dialog", accept: true });
  await settle(250);
  expect(browser.called("Page.handleJavaScriptDialog")).toEqual([]);
  expect(browser.called(sizes)).toEqual([]);
  // Given back: the same dialog, now with its answers, and the person's size
  // with their next action.
  setHolds(chatHolds([id(1)], [id(1)]));
  await until(() => view.of("dialog").length === 3);
  expect(view.of("control").at(-1)).toEqual({ t: "control", by: null });
  view.send({ t: "dialog", accept: false });
  await until(() => browser.called("Page.handleJavaScriptDialog").length > 0);
  expect(browser.called("Page.handleJavaScriptDialog")[0]?.params).toEqual({
    accept: false,
  });
  view.send({ t: "text", text: "dál" });
  await until(() => browser.called(sizes).length > 0);
  view.socket.close();
});

test("files reach no tab the Chat controls: neither a drop nor an answered chooser, and the view offers none", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base, setHolds } = await serve(browser, {
    ...chatHolds([id(1)], [id(1)]),
    serverRuns: () => true,
    controlEveryMs: 20,
  });
  const view = await person(base, id(1));
  await until(() => view.of("upload-token").length > 0);
  const chooser = () =>
    browser.emit(
      "Page.fileChooserOpened",
      { frameId: "F", mode: "selectSingle", backendNodeId: 42 },
      `S-${id(1)}`,
    );
  chooser();
  await until(() => view.of("files").length > 0);
  const send = (token: string, fields: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields))
      form.append(name, value);
    form.append("file", new File(["obsah"], "faktura.pdf"));
    return fetch(`${base}/t/${id(1)}/files?token=${token}`, {
      method: "POST",
      headers: { Host: host, Origin: origin },
      body: form,
    });
  };
  const chosen = String(view.of("files")[0]?.token);
  const own = String(view.of("upload-token")[0]?.token);
  setHolds(chatHolds([id(1)]));
  await until(() => view.of("control").length > 0);
  for (const response of [
    await send(chosen, {}),
    await send(own, { deliver: "drop", x: "5", y: "5" }),
  ]) {
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "not-accepted" });
  }
  // Refused before anything was written down.
  expect(await readdir(join(root ?? "", "uploads")).catch(() => [])).toEqual(
    [],
  );
  chooser();
  // One no file could answer: the Chat's panel says it, not this view.
  browser.emit(
    "Page.fileChooserOpened",
    { frameId: "F", mode: "selectSingle" },
    `S-${id(1)}`,
  );
  await settle(100);
  expect(view.of("files")).toHaveLength(1);
  expect(view.of("files-refused")).toEqual([]);
  expect(browser.called("DOM.setFileInputFiles")).toEqual([]);
  expect(browser.called("Input.dispatchDragEvent")).toEqual([]);
  view.socket.close();
});

/** A tab the Chat has not taken over yet, with a person in it, and a browser
 * that keeps back its answer to one method until `answer` is called. */
async function slowBrowser(method: string) {
  const browser = new FakeBrowser([tab(1)]);
  const served = await serve(browser, {
    ...chatHolds([id(1)], [id(1)]),
    serverRuns: () => true,
    controlEveryMs: 20,
  });
  const view = await person(served.base, id(1));
  await until(() => view.of("upload-token").length > 0);
  view.send({ t: "hello", width: 700, height: 500, dpr: 1, resize: true });
  await until(() => browser.called(sizes).length > 0);
  await settle();
  let answer = () => {};
  browser.holdReply = {
    method,
    until: new Promise((resolve) => {
      answer = resolve;
    }),
  };
  const before = browser.called(method).length;
  const from = browser.calls.length;
  return {
    ...served,
    browser,
    view,
    /** Once the browser was asked it, the Chat takes the tab over, and only
     * then the answer comes. Returns what was asked since the start. */
    takenOver: async () => {
      await until(() => browser.called(method).length > before);
      served.setHolds(chatHolds([id(1)]));
      await until(() => view.of("control").length > 0);
      answer();
      await settle(100);
      return browser.calls.slice(from).map((call) => call.method);
    },
  };
}

test("a step back that waits for the tab's history when the Chat takes the tab over is not made", async () => {
  const { view, takenOver } = await slowBrowser("Page.getNavigationHistory");
  view.send({ t: "nav", action: "back" });
  expect(await takenOver()).not.toContain("Page.navigateToHistoryEntry");
  view.socket.close();
});

test("a window whose bars are being measured when the Chat takes the tab over keeps its size", async () => {
  const { view, takenOver } = await slowBrowser("Browser.getWindowForTarget");
  view.send({ t: "size", width: 900, height: 600, dpr: 1 });
  expect(await takenOver()).not.toContain(sizes);
  view.socket.close();
});

test("files dragged over the page when the Chat takes the tab over are not dropped", async () => {
  const { base, browser, view, takenOver } = await slowBrowser(
    "Input.dispatchDragEvent",
  );
  const form = new FormData();
  form.append("deliver", "drop");
  form.append("x", "5");
  form.append("y", "5");
  form.append("file", new File(["obsah"], "faktura.pdf"));
  const response = fetch(
    `${base}/t/${id(1)}/files?token=${view.of("upload-token")[0]?.token}`,
    { method: "POST", headers: { Host: host, Origin: origin }, body: form },
  );
  await takenOver();
  expect(
    browser.called("Input.dispatchDragEvent").map((call) => call.params.type),
  ).toEqual(["dragEnter"]);
  expect((await response).status).toBe(409);
  view.socket.close();
});

test("a chooser whose input is being read when the Chat takes the tab over is not offered", async () => {
  const { browser, view, takenOver } = await slowBrowser("DOM.describeNode");
  browser.emit(
    "Page.fileChooserOpened",
    { frameId: "F", mode: "selectSingle", backendNodeId: 42 },
    `S-${id(1)}`,
  );
  await takenOver();
  expect(view.of("files")).toEqual([]);
  view.socket.close();
});

test("input behind a press whose control is looked for ends with it when the Chat takes the tab over, and takes no size for later", async () => {
  const { browser, view, setHolds, takenOver } = await slowBrowser(
    "Page.createIsolatedWorld",
  );
  view.send({ t: "mouse", type: "mousePressed", ...point });
  view.send({ t: "text", text: "za klikem" });
  const asked = await takenOver();
  expect(asked).not.toContain("Input.dispatchMouseEvent");
  expect(asked).not.toContain("Input.insertText");
  // The Chat sized the window meanwhile: with the tab the person's again,
  // their first input gives it their size.
  const sized = browser.called(sizes).length;
  setHolds(chatHolds([id(1)], [id(1)]));
  await until(() => view.of("control").length === 2);
  view.send({ t: "text", text: "už zase" });
  await until(() => browser.called(sizes).length > sized);
  view.socket.close();
});

test("a page that comes back while the hub is still connecting hears first that the Chat controls its tab", async () => {
  const browser = new FakeBrowser([tab(1)]);
  let early: Awaited<ReturnType<typeof person>> | undefined;
  await serve(browser, {
    ...chatHolds([id(1)]),
    serverRuns: () => true,
    // After the browser reported its tabs, before the hub is ready.
    sweepCookies: async () => {
      expect(service?.hub.ready).toBe(false);
      early = await person(`http://127.0.0.1:${service?.server.port}`, id(1));
      await until(() => (early?.messages.length ?? 0) > 0);
      return { removed: 0, remaining: 0, github: null };
    },
  });
  expect(early?.messages[0]).toEqual({ t: "control", by: "chat" });
  early?.socket.close();
});

test("the hub reads the Chat's own file and its process: a killed server gives its tabs to the people, also to a later process with its number", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "people-holders-")));
  const holders = join(dir, "holders");
  await mkdir(holders, { mode: 0o700 });
  const child = Bun.spawn(["sleep", "60"]);
  const start = processStart(child.pid);
  const write = (server: unknown) =>
    writeFile(
      join(holders, `${chatStrip}.json`),
      JSON.stringify({
        strip: chatStrip,
        label: "Lazurio Chat",
        tabs: [id(1)],
        server,
      }),
    );
  await write({ pid: child.pid, start });
  const browser = new FakeBrowser([tab(1)]);
  try {
    const { base, refresh } = await serve(browser, {
      holds: holdsReader({ holders }),
      controlEveryMs: 20,
    });
    const view = await person(base, id(1));
    await until(() => view.of("info").length > 0);
    expect(view.of("control")).toEqual([{ t: "control", by: "chat" }]);
    // The lists name who holds the tab, never the server.
    expect(service?.hub.list().find((t) => t.id === id(1))?.holders).toEqual([
      { strip: chatStrip, label: "Lazurio Chat" },
    ]);
    // The file of a server that ended: its number now names another process.
    await write({ pid: child.pid, start: Number(start) - 1 });
    refresh();
    await until(() => view.of("control").length === 2);
    await write({ pid: child.pid, start });
    refresh();
    await until(() => view.of("control").length === 3);
    // Killed: no file changes and nobody asks.
    child.kill("SIGKILL");
    await until(() => view.of("control").length === 4);
    expect(view.of("control").map(({ by }) => by)).toEqual([
      "chat",
      null,
      "chat",
      null,
    ]);
    view.send({ t: "text", text: "zachráněno" });
    await until(() => browser.called("Input.insertText").length > 0);
    view.socket.close();
  } finally {
    child.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
});

test("Přehled still closes a tab the Chat controls, for everyone and with Vrátit", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, {
    ...chatHolds([id(1)]),
    serverRuns: () => true,
    graceMs: 40,
  });
  const closed = await loopback(base, `/.lazurio/tabs/${id(1)}/close`, {
    method: "POST",
  });
  expect(closed.status).toBe(202);
  await until(() => closedTargets(browser).includes(id(1)));
});

// ---- Closing (F39 point 9, F47 point 5) -----------------------------------------

test("a closed person's tab closes its remote tab after the grace; a tab an agent works in stays", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, { graceMs: 60, working: [id(1)] });
  const make = async () => {
    const response = await fetch(`${base}/api/tabs`, {
      method: "POST",
      headers: {
        Host: host,
        Origin: origin,
        "content-type": "application/json",
      },
      body: "{}",
    });
    return ((await response.json()) as { id: string }).id;
  };
  const own = await make();
  const view = await person(base, own);
  await until(() => view.of("info").length > 0);
  view.socket.close();
  await until(() => closedTargets(browser).includes(own));
  // An agent's window it works in stays after its viewer leaves.
  const agent = await person(base, id(1));
  await until(() => agent.of("info").length > 0);
  agent.socket.close();
  await settle(150);
  expect(closedTargets(browser)).not.toContain(id(1));
});

test("a tab an agent works in stays; once the agent stops, it ends after the grace of Vrátit", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const { setHolds } = await serve(browser, {
    graceMs: 60_000,
    releaseGraceMs: 40,
    working: [id(1), id(2)],
  });
  await settle(80);
  expect(closedTargets(browser)).toEqual([]);
  // The agent of id(1) stopped: its daemon ended, its binding stays.
  setHolds({ working: [id(2)], idle: [id(1)] });
  await until(() => closedTargets(browser).includes(id(1)));
  await settle(80);
  expect(closedTargets(browser)).not.toContain(id(2));
});

test("a tab a strip holds stays without viewers; after its last hold it ends unless held again within the grace", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const { setHolds } = await serve(browser, {
    unviewedGraceMs: 60_000,
    releaseGraceMs: 300,
    holders: { "t3-a": [id(1), id(2)], "t3-b": [id(2)] },
  });
  const graceOf = (target: string) =>
    service?.hub.list().find((t) => t.id === target)?.grace ?? null;
  await settle(120);
  expect(closedTargets(browser)).toEqual([]);
  // Thread a lets go of both; thread b still holds id(2).
  setHolds({ holders: { "t3-b": [id(2)] } });
  await until(() => graceOf(id(1))?.kind === "release");
  expect(graceOf(id(2))).toBeNull();
  // Vrátit in thread a within the grace: held again.
  setHolds({ holders: { "t3-a": [id(1)], "t3-b": [id(2)] } });
  await until(() => graceOf(id(1)) === null);
  await settle(400);
  expect(closedTargets(browser)).toEqual([]);
  // Both threads let go of id(2): it ends; id(1) stays held.
  setHolds({ holders: { "t3-a": [id(1)] } });
  await until(() => closedTargets(browser).includes(id(2)));
  expect(closedTargets(browser)).not.toContain(id(1));
});

test("an own tab nobody views or holds closes; an agent's tab stays while it works", async () => {
  const browser = new FakeBrowser();
  // The fake's first two new tabs are id(100) and id(101); an agent works
  // in the first.
  const { base } = await serve(browser, { graceMs: 40, working: [id(100)] });
  const make = async () => {
    const response = await fetch(`${base}/api/tabs`, {
      method: "POST",
      headers: {
        Host: host,
        Origin: origin,
        "content-type": "application/json",
      },
      body: "{}",
    });
    return ((await response.json()) as { id: string }).id;
  };
  const bound = await make();
  expect(bound).toBe(id(100));
  const view = await person(base, bound);
  await until(() => view.of("info").length > 0);
  view.socket.close();
  const unopened = await make();
  await until(() => closedTargets(browser).includes(unopened));
  await settle(100);
  expect(closedTargets(browser)).not.toContain(bound);
});

test("a tab a page opened closes when nobody views or holds it; the tabs agents work in stay", async () => {
  // id(1) is an agent's window; its page opens two tabs, and an agent works
  // in the second.
  const browser = new FakeBrowser([tab(1)]);
  await serve(browser, { graceMs: 40, working: [id(1), id(3)] });
  browser.created(
    tab(2, {
      url: "https://example.com/a",
      openerId: id(1),
      canAccessOpener: false,
    }),
  );
  browser.created(
    tab(3, {
      url: "https://example.com/b",
      openerId: id(1),
      canAccessOpener: false,
    }),
  );
  await until(() => closedTargets(browser).includes(id(2)));
  await settle(120);
  expect(closedTargets(browser)).not.toContain(id(3));
  expect(closedTargets(browser)).not.toContain(id(1));
});

test("after a start, a tab nothing holds gets the time of a new tab; before, the view never closed it", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  await serve(browser, {
    unviewedGraceMs: 60,
    holders: { launchpad: [id(2)] },
  });
  await until(() => closedTargets(browser).includes(id(1)));
  await settle(100);
  expect(closedTargets(browser)).not.toContain(id(2));
});

test("a failed read of the holds lets no tab go", async () => {
  // id(2) is held by nothing: its grace ends, but the read before closing
  // fails, so it stays.
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const { failHolds, setHolds } = await serve(browser, {
    working: [id(1)],
    releaseGraceMs: 30,
    unviewedGraceMs: 100,
  });
  failHolds(true);
  setHolds({});
  await settle(300);
  expect(closedTargets(browser)).toEqual([]);
});

// ---- The list of live tabs (F47 point 4) -----------------------------------------

test("the hub writes the list of live tabs whenever one appears or ends, never while it does not know the browser's targets", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base, writes } = await serve(browser, {
    releaseGraceMs: 30,
    reconnectMs: 250,
    holders: { launchpad: [id(1)] },
  });
  const last = () => writes.at(-1) ?? null;
  // After discovery: every page but the hub's blank window.
  await until(() => last() !== null);
  expect(last()).toEqual([id(1)]);
  const opened = await loopback(base, "/.lazurio/tabs", {
    method: "POST",
    body: { url: "https://example.com/n" },
  });
  const fresh = String(opened.body.id);
  await until(() => last()?.includes(fresh) === true);
  await loopback(base, `/.lazurio/tabs/${fresh}/close`, { method: "POST" });
  await until(() => last()?.includes(fresh) === false);
  // The browser goes away and comes back restarted, with new ids: nothing is
  // written while the hub does not know its targets, then the new list.
  const before = writes.length;
  browser.drop();
  browser.targets.delete(id(1));
  browser.targets.set(id(5), tab(5));
  await settle(150);
  expect(service?.hub.connected).toBe(false);
  expect(writes.length).toBe(before);
  await until(() => JSON.stringify(last()) === JSON.stringify([id(5)]));
});

test("the hub takes a snapshot again on its beat, so a record made after its tab ended meets a newer list", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { writes, takenAts } = await serve(browser, {
    holdsEveryMs: 60,
    holders: { launchpad: [id(1)] },
  });
  await until(() => writes.length > 0);
  const before = writes.length;
  await settle(300);
  expect(writes.length).toBeGreaterThanOrEqual(before + 3);
  expect(writes.at(-1)).toEqual([id(1)]);
  // Each snapshot is stamped with the boot clock when it began, later each
  // time.
  for (let n = 1; n < takenAts.length; n++)
    expect(takenAts[n] as number).toBeGreaterThan(takenAts[n - 1] as number);
});

test("snapshots are stamped by the boot clock, whatever the wall clock does", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { writes, takenAts } = await serve(browser, {
    holdsEveryMs: 50,
    holders: { launchpad: [id(1)] },
  });
  await until(() => writes.length > 0);
  // The wall clock steps back an hour.
  const realNow = Date.now;
  const back = realNow() - 3_600_000;
  Date.now = () => back;
  try {
    const before = takenAts.length;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(takenAts.length).toBeGreaterThan(before);
    for (let n = 1; n < takenAts.length; n++)
      expect(takenAts[n] as number).toBeGreaterThan(takenAts[n - 1] as number);
  } finally {
    Date.now = realNow;
  }
});

test("a live tab whose event reaches the hub late is in the list, because the list is a snapshot of the browser", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { writes } = await serve(browser, {
    holdsEveryMs: 60,
    holders: { launchpad: [id(1)] },
  });
  // Chrome has the target, but its targetCreated has not reached the hub.
  browser.targets.set(id(7), tab(7));
  const before = writes.length;
  await until(() => writes.length > before + 1);
  expect(service?.hub.list().some((t) => t.id === id(7))).toBe(false);
  expect(writes.at(-1)).toEqual([id(1), id(7)]);
});

test("a holder directory that cannot be read lets no tab go until a read succeeds and shows the release", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "people-holders-")));
  const holders = join(dir, "holders");
  await mkdir(holders, { mode: 0o700 });
  const hold = (tabs: string[]) =>
    writeFile(
      join(holders, "launchpad.json"),
      JSON.stringify({ strip: "launchpad", label: "Launchpad", tabs }),
    );
  await hold([id(1)]);
  const browser = new FakeBrowser([tab(1)]);
  const { refresh } = await serve(browser, {
    releaseGraceMs: 40,
    unviewedGraceMs: 60_000,
    holds: holdsReader({ holders }),
  });
  try {
    expect(
      service?.hub.list().find((t) => t.id === id(1))?.holders,
    ).toHaveLength(1);
    // The directory becomes unreadable: the hub keeps its last reading.
    await chmod(holders, 0o000);
    refresh();
    await settle(300);
    expect(closedTargets(browser)).toEqual([]);
    expect(
      service?.hub.list().find((t) => t.id === id(1))?.holders,
    ).toHaveLength(1);
    // Readable again, and the Launchpad let go: now the release counts.
    await chmod(holders, 0o700);
    await hold([]);
    refresh();
    await until(() => closedTargets(browser).includes(id(1)));
  } finally {
    await chmod(holders, 0o700).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

// Root decision 0191 point 32, which changes F47 point 5: before, one holder
// file the hub could not read kept every tab of the Environment.
test("one holder file that cannot be read keeps only its own tabs: another app's release still ends a tab", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "people-holders-")));
  const holders = join(dir, "holders");
  await mkdir(holders, { mode: 0o700 });
  const hold = (strip: string, tabs: string[]) =>
    writeFile(
      join(holders, `${strip}.json`),
      JSON.stringify({ strip, label: strip, tabs }),
    );
  await hold("launchpad", [id(1)]);
  await hold("t3-a", [id(2)]);
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const { refresh } = await serve(browser, {
    releaseGraceMs: 40,
    unviewedGraceMs: 60_000,
    holds: holdsReader({ holders }),
  });
  try {
    expect(service?.hub.list().map((t) => t.holders.length)).toEqual([1, 1]);
    // The Launchpad's file breaks; the thread lets go of its tab.
    await writeFile(join(holders, "launchpad.json"), "{");
    await hold("t3-a", []);
    refresh();
    await until(() => closedTargets(browser).includes(id(2)));
    await settle(200);
    expect(closedTargets(browser)).toEqual([id(2)]);
    expect(service?.hub.list().find((t) => t.id === id(1))?.holders).toEqual([
      { strip: "launchpad", label: "launchpad" },
    ]);
    // Mended, and the Launchpad let go: now its release counts.
    await hold("launchpad", []);
    refresh();
    await until(() => closedTargets(browser).includes(id(1)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an agent whose .pid cannot be understood keeps its tab; a .pid of an ended process lets it go", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "people-sockets-")));
  const sockets = join(dir, "agent-browser");
  await mkdir(sockets, { mode: 0o700 });
  await writeFile(
    join(sockets, "codex-1.target"),
    JSON.stringify({ targetId: id(1) }),
  );
  await writeFile(join(sockets, "codex-1.pid"), "");
  const browser = new FakeBrowser([tab(1)]);
  const { refresh } = await serve(browser, {
    releaseGraceMs: 40,
    unviewedGraceMs: 60,
    holds: holdsReader({ sockets }),
  });
  try {
    await settle(300);
    expect(closedTargets(browser)).toEqual([]);
    // A well-formed id of a process that does not run: the agent ended.
    await writeFile(join(sockets, "codex-1.pid"), "4194303");
    refresh();
    await until(() => closedTargets(browser).includes(id(1)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("while the browser is away, close and restore change nothing and answer 503", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, {
    reconnectMs: 60_000,
    holders: { launchpad: [id(1)] },
  });
  // A viewer keeps the tab known to the hub across the lost connection.
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.drop();
  await until(() => service?.hub.connected === false);
  expect(service?.hub.hasTab(id(1))).toBe(true);
  for (const action of ["close", "restore"])
    expect(
      (
        await loopback(base, `/.lazurio/tabs/${id(1)}/${action}`, {
          method: "POST",
        })
      ).status,
    ).toBe(503);
  expect(service?.hub.list().find((t) => t.id === id(1))?.closing).toBeNull();
  view.socket.close();
});

// ---- The hub's blank window (F47 point 5) -----------------------------------------

test("the hub keeps Chrome's first window as its own, never closes or lists it, and opens another when someone uses it", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, { graceMs: 30, working: [id(1)] });
  await settle(100);
  expect(closedTargets(browser)).toEqual([]);
  expect(browser.called("Target.createTarget")).toEqual([]);
  const listed = (await loopback(base, "/.lazurio/tabs")).body
    .tabs as TabFacts[];
  expect(listed.map((t) => t.id)).toEqual([id(1)]);
  // Someone navigated it: a tab like any other now, and a new blank one.
  browser.emit("Target.targetInfoChanged", {
    targetInfo: {
      type: "page",
      targetId: firstWindow,
      url: "https://example.com/x",
      title: "",
    },
  });
  await until(() => browser.called("Target.createTarget").length === 1);
  expect(browser.called("Target.createTarget")[0]?.params).toEqual({
    url: "about:blank",
    newWindow: true,
  });
  // The used window nobody views or holds ends; the new one stays.
  await until(() => closedTargets(browser).includes(firstWindow));
  await settle(100);
  expect(closedTargets(browser)).toEqual([firstWindow]);
});

test("a browser without a blank window gets one from the hub, and another when it closes", async () => {
  const browser = new FakeBrowser([tab(1)], false);
  await serve(browser, { working: [id(1)] });
  await until(() => browser.called("Target.createTarget").length === 1);
  const keeper = id(100);
  browser.emit("Target.targetDestroyed", { targetId: keeper });
  await until(() => browser.called("Target.createTarget").length === 2);
});

// ---- The Launchpad's requests (F47 point 6) ---------------------------------------

test("the tab requests exist only on loopback and never for a browser", () => {
  const ask = (
    method: string,
    path: string,
    headers: {
      host?: string;
      origin?: string | null;
      fetchSite?: string | null;
    } = {},
  ) =>
    classifyRequest(
      {
        method,
        url: `http://x${path}`,
        host: headers.host ?? "127.0.0.1:4100",
        origin: headers.origin ?? null,
        upgrade: false,
        fetchSite: headers.fetchSite ?? null,
      },
      origin,
      4100,
    );
  const target = id(5);
  expect(ask("GET", "/.lazurio/tabs")).toEqual({ kind: "tabs" });
  expect(ask("GET", "/.lazurio/tabs", { host: "localhost:4100" })).toEqual({
    kind: "tabs",
  });
  expect(ask("POST", "/.lazurio/tabs")).toEqual({ kind: "open" });
  expect(ask("POST", `/.lazurio/tabs/${target}/close`)).toEqual({
    kind: "close",
    targetId: target,
  });
  expect(ask("POST", `/.lazurio/tabs/${target.toLowerCase()}/restore`)).toEqual(
    {
      kind: "restore",
      targetId: target,
    },
  );
  // Through the gateway, which sends the view's own host, they do not exist.
  expect(ask("GET", "/.lazurio/tabs", { host })).toEqual({
    kind: "refused",
    status: 404,
    error: "not-found",
  });
  expect(
    ask("POST", `/.lazurio/tabs/${target}/close`, { host, origin }),
  ).toMatchObject({ status: 404 });
  // A page in the Environment's own browser reaches the loopback too.
  for (const headers of [
    { origin: "https://evil.example" },
    { origin: "null" },
    { fetchSite: "cross-site" },
    { fetchSite: "same-origin" },
    { fetchSite: "none" },
  ])
    expect(ask("POST", `/.lazurio/tabs/${target}/close`, headers)).toEqual({
      kind: "refused",
      status: 403,
      error: "browser-request",
    });
  expect(ask("GET", `/.lazurio/tabs/${target}/close`)).toMatchObject({
    status: 405,
  });
  expect(ask("DELETE", "/.lazurio/tabs")).toMatchObject({ status: 405 });
  expect(
    ask("GET", "/.lazurio/tabs/nope/close", { host: "127.0.0.1:4100" }),
  ).toMatchObject({
    status: 421,
  });
});

test("the list names each tab's opener, holders, agents and countdown", async () => {
  const browser = new FakeBrowser([
    tab(1),
    tab(2, { url: "https://example.com/p" }),
  ]);
  const { base } = await serve(browser, {
    working: [id(1)],
    holders: { "t3-x": [id(2)], launchpad: [id(2)] },
    unviewedGraceMs: 60_000,
  });
  const opened = await loopback(base, "/.lazurio/tabs", {
    method: "POST",
    body: { url: "https://example.com/new", strip: "t3-x" },
  });
  expect(opened.status).toBe(201);
  expect(opened.body.view).toBe(`${origin}/t/${opened.body.id}`);
  expect(browser.called("Target.createTarget")[0]?.params).toEqual({
    url: "https://example.com/new",
    newWindow: true,
  });
  const listed = (await loopback(base, "/.lazurio/tabs")).body
    .tabs as TabFacts[];
  const byId = new Map(listed.map((t) => [t.id, t]));
  expect(byId.get(id(1))).toMatchObject({
    opener: { kind: "agent", session: `codex-${id(1).slice(-4)}` },
    agents: [`codex-${id(1).slice(-4)}`],
    holders: [],
    grace: null,
    closing: null,
  });
  expect(
    byId
      .get(id(2))
      ?.holders.map((h) => h.strip)
      .sort(),
  ).toEqual(["launchpad", "t3-x"]);
  const fresh = byId.get(String(opened.body.id));
  expect(fresh?.opener).toEqual({ kind: "new-tab", strip: "t3-x" });
  expect(fresh?.grace?.kind).toBe("unviewed");
  expect(Date.parse(String(fresh?.openedAt))).toBeGreaterThan(0);
  expect(byId.has(firstWindow)).toBe(false);
  // Not an address the bar may open, or a strip that is no file name.
  for (const body of [
    { url: "javascript:alert(1)" },
    { url: "file:///etc/passwd" },
    { url: "https://example.com", strip: "../x" },
    { url: 42 },
  ])
    expect(
      (await loopback(base, "/.lazurio/tabs", { method: "POST", body })).status,
    ).toBe(400);
  // A browser's request is refused even on loopback.
  const refused = await loopback(base, "/.lazurio/tabs", {
    headers: { Origin: "https://evil.example" },
  });
  expect(refused.status).toBe(403);
});

test("the list with heap=1 adds each tab's JavaScript heap from its own session, null where the read fails or is late; without it nothing changes", async () => {
  const browser = new FakeBrowser([tab(1), tab(2), tab(3)]);
  browser.heaps.set(id(1), "hang");
  browser.heaps.set(id(2), "fail");
  browser.heaps.set(id(3), { usedSize: 12_345_678, totalSize: 20_000_000 });
  const { base } = await serve(browser);
  // Every page has its session, the hub's blank window too.
  await until(() => browser.called("Page.getFrameTree").length >= 4);
  const started = Date.now();
  const listed = (await loopback(base, "/.lazurio/tabs?heap=1")).body
    .tabs as TabFacts[];
  // Each read waits 500 ms at most, and all are asked at once: the tab
  // after the one that never answers is not kept waiting for it.
  expect(Date.now() - started).toBeLessThan(1_500);
  const asked = browser.heapAskedAt;
  expect(Math.max(...asked) - Math.min(...asked)).toBeLessThan(250);
  const byId = new Map(listed.map((t) => [t.id, t]));
  expect(byId.get(id(1))?.heap).toBeNull();
  expect(byId.get(id(2))?.heap).toBeNull();
  expect(byId.get(id(3))?.heap).toEqual({
    used: 12_345_678,
    total: 20_000_000,
  });
  expect(
    browser
      .called("Runtime.getHeapUsage")
      .map((call) => call.sessionId)
      .sort(),
  ).toEqual([`S-${id(1)}`, `S-${id(2)}`, `S-${id(3)}`]);
  // Without it the list is as it was, and no heap is read.
  const reads = browser.called("Runtime.getHeapUsage").length;
  const plain = (await loopback(base, "/.lazurio/tabs")).body.tabs as Record<
    string,
    unknown
  >[];
  expect(plain.map((t) => t.id).sort()).toEqual([id(1), id(2), id(3)]);
  for (const t of plain) expect(Object.hasOwn(t, "heap")).toBe(false);
  expect(browser.called("Runtime.getHeapUsage").length).toBe(reads);
  // The Runtime domain is never enabled, so no page can tell.
  expect(browser.called("Runtime.enable")).toEqual([]);
});

test("the Launchpad's hub client reads the service's own answers on loopback, with no Origin or Sec-Fetch-Site", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, { holders: { launchpad: [id(1)] } });
  await until(() => browser.called("Page.getFrameTree").length >= 2);
  const entry = { origin, listenPort: Number(new URL(base).port) };
  expect(await listTabs(entry, { heap: true })).toMatchObject({
    kind: "tabs",
    tabs: [
      {
        id: id(1),
        heap: { used: 1_000_000, total: 2_000_000 },
        holders: [{ strip: "launchpad", label: "Strip launchpad" }],
      },
    ],
  });
  const opened = await openTab(entry, "https://example.com/new", "launchpad");
  if (opened.kind !== "opened") throw new Error("The hub opened no tab");
  expect(browser.called("Target.createTarget")[0]?.params).toEqual({
    url: "https://example.com/new",
    newWindow: true,
  });
  const listed = await listTabs(entry, { heap: false });
  if (listed.kind !== "tabs") throw new Error("The hub listed no tabs");
  const fresh = listed.tabs.find((t) => t.id === opened.tab);
  expect(fresh?.opener).toEqual({ kind: "new-tab", strip: "launchpad" });
  expect(fresh && Object.hasOwn(fresh, "heap")).toBe(false);
  expect(await closeTab(entry, opened.tab)).toMatchObject({ kind: "closing" });
  expect(await restoreTab(entry, opened.tab)).toEqual({ kind: "restored" });
  // The same page for the same strip again is that tab (decision F57).
  expect(await openTab(entry, "https://example.com/new", "launchpad")).toEqual({
    kind: "opened",
    tab: opened.tab,
    reused: true,
  });
  // A held tab counts nothing down: nothing to restore.
  expect(await restoreTab(entry, id(1))).toEqual({
    kind: "refused",
    reason: "nothing-to-restore",
  });
  expect(await closeTab(entry, id(77))).toEqual({
    kind: "refused",
    reason: "not-found",
  });
  expect(await restoreTab(entry, id(77))).toEqual({
    kind: "refused",
    reason: "not-found",
  });
  expect(await openTab(entry, "javascript:alert(1)", null)).toEqual({
    kind: "refused",
    reason: "invalid-request",
  });
});

test("a close for everyone ends a held tab after the grace, and Vrátit within it keeps the tab", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const { base } = await serve(browser, {
    releaseGraceMs: 80,
    working: [id(2)],
    holders: { "t3-a": [id(1)], launchpad: [id(2)] },
  });
  const closing = await loopback(base, `/.lazurio/tabs/${id(1)}/close`, {
    method: "POST",
  });
  expect(closing.status).toBe(202);
  expect(Date.parse(String(closing.body.closing))).toBeGreaterThan(
    Date.now() - 1_000,
  );
  const restored = await loopback(base, `/.lazurio/tabs/${id(1)}/restore`, {
    method: "POST",
  });
  expect(restored).toEqual({ status: 200, body: { restored: true } });
  await settle(160);
  expect(closedTargets(browser)).toEqual([]);
  // Held and with an agent working in it: closed for everyone all the same.
  expect(
    (await loopback(base, `/.lazurio/tabs/${id(2)}/close`, { method: "POST" }))
      .status,
  ).toBe(202);
  const listed = (await loopback(base, "/.lazurio/tabs")).body
    .tabs as TabFacts[];
  expect(listed.find((t) => t.id === id(2))?.closing).not.toBeNull();
  await until(() => closedTargets(browser).includes(id(2)));
  // Unknown tabs and nothing to restore.
  expect(
    (await loopback(base, `/.lazurio/tabs/${id(77)}/close`, { method: "POST" }))
      .status,
  ).toBe(404);
  expect(
    (
      await loopback(base, `/.lazurio/tabs/${id(77)}/restore`, {
        method: "POST",
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await loopback(base, `/.lazurio/tabs/${id(1)}/restore`, {
        method: "POST",
      })
    ).status,
  ).toBe(409);
  // The hub's blank window cannot be closed this way.
  expect(
    (
      await loopback(base, `/.lazurio/tabs/${firstWindow}/close`, {
        method: "POST",
      })
    ).status,
  ).toBe(404);
});

test("a close for everyone whose grace ends while the browser is away finishes after the reconnect", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, {
    releaseGraceMs: 40,
    reconnectMs: 250,
    holders: { launchpad: [id(1)] },
  });
  expect(
    (await loopback(base, `/.lazurio/tabs/${id(1)}/close`, { method: "POST" }))
      .status,
  ).toBe(202);
  browser.drop();
  await settle(120);
  expect(service?.hub.connected).toBe(false);
  expect(closedTargets(browser)).toEqual([]);
  await until(() => closedTargets(browser).includes(id(1)));
});

test("a tab that goes away tells its viewers", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.emit("Target.targetDestroyed", { targetId: id(1) });
  await view.closed;
  expect(view.of("closed")).toEqual([{ t: "closed" }]);
  // A tab that no longer exists, opened again (a reload after a browser
  // restart): told so, not left reconnecting.
  const stale = await person(base, id(77));
  await stale.closed;
  expect(stale.of("closed")).toEqual([{ t: "closed" }]);
});

test("while the browser is away, a new socket is told to try again, never that its tab is gone", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser, { reconnectMs: 60_000 });
  browser.drop();
  await until(() => service?.hub.connected === false);
  const view = await person(base, id(1));
  await view.closed;
  expect(view.of("browser")).toEqual([{ t: "browser", state: "reconnecting" }]);
  expect(view.of("closed")).toEqual([]);
});

test("a lost browser connection is reported and the view resumes on its tab", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  browser.drop();
  await until(() => view.of("browser").some((m) => m.state === "reconnecting"));
  await until(
    () => browser.connections >= 2 && service?.hub.connected === true,
  );
  await until(
    () => view.of("browser").filter((m) => m.state === "connected").length >= 2,
  );
  expect(
    browser
      .called("Target.attachToTarget")
      .filter((c) => c.params.targetId === id(1)).length,
  ).toBeGreaterThanOrEqual(2);
  view.socket.close();
});

// ---- Flow control ------------------------------------------------------------

test("a slow viewer holds Chrome's next frame instead of the service's memory", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = new BrowserHub({
    connect: browser.connect,
    holds: async () => noHolds,
    uploadDirectory: tmpdir(),
    screen: { width: 1920, height: 1080 },
    log: () => {},
    reconnectMs: 20,
  });
  hub.start();
  await until(() => hub.connected);
  let backlog = 2 << 20;
  const viewer: Viewer = {
    send: () => {},
    sendFrame: () => {},
    buffered: () => backlog,
    close: () => {},
    size: null,
    resize: true,
    picture: "standard",
    acks: false,
  };
  await until(() => hub.attach(id(1), viewer));
  await hub.handle(id(1), viewer, {
    t: "hello",
    width: 800,
    height: 600,
    dpr: 1,
    resize: false,
  });
  await until(() => browser.called("Page.startScreencast").length > 0);
  browser.emit(
    "Page.screencastFrame",
    {
      data: jpeg.toString("base64"),
      sessionId: 9,
      metadata: { deviceWidth: 800, deviceHeight: 600 },
    },
    `S-${id(1)}`,
  );
  await settle();
  expect(browser.called("Page.screencastFrameAck")).toHaveLength(0);
  backlog = 0;
  hub.drained(id(1));
  await until(() => browser.called("Page.screencastFrameAck").length === 1);
  // A pop-up viewer (resize false) never resizes its window.
  expect(browser.called("Browser.setWindowBounds")).toHaveLength(0);
  hub.stop();
});

// F39's addendum of 2026-10-13, #370: a page that acknowledges its frames has
// at most two of them on the way; the newest waits in the hub. Chrome makes
// the next frame only when it is acked, and the hub acks it only as far as
// every viewer has room, so a fast-changing page no longer fills the buffers
// on a slow link. A viewer that holds Chrome without progress for `stallMs`
// holds the others no longer.

/** A hub on a scripted browser, with the given stall (long by default). */
async function flowHub(browser: FakeBrowser, stallMs = 60_000) {
  const hub = new BrowserHub({
    connect: browser.connect,
    holds: async () => noHolds,
    uploadDirectory: tmpdir(),
    screen: { width: 1920, height: 1080 },
    log: () => {},
    reconnectMs: 20,
    stallMs,
  });
  hub.start();
  await until(() => hub.ready);
  return hub;
}

/** A person's view as the hub sees it: the numbers of the frames it got,
 * acks the test sends for it, and its socket's backlog. */
async function flowViewer(
  hub: BrowserHub,
  target: string,
  acks: boolean,
  backlog: () => number = () => 0,
) {
  const got: number[] = [];
  const viewer: Viewer = {
    send: () => {},
    sendFrame: (frame) => {
      const seq = decodeFrame(frame)?.header.seq;
      if (seq !== undefined) got.push(seq);
    },
    buffered: backlog,
    close: () => {},
    size: null,
    resize: false,
    picture: "standard",
    acks: false,
  };
  await until(() => hub.attach(target, viewer));
  await hub.handle(target, viewer, {
    t: "hello",
    width: 800,
    height: 600,
    dpr: 1,
    resize: false,
    ...(acks ? { acks } : {}),
  });
  const ack = (frame: number) =>
    hub.handle(target, viewer, { t: "ack", frame });
  return { viewer, got, ack };
}

/** Chrome's next screencast frame of a tab. */
function chromeFrame(browser: FakeBrowser, target: string, deviceWidth = 800) {
  browser.emit(
    "Page.screencastFrame",
    {
      data: jpeg.toString("base64"),
      sessionId: 1,
      metadata: { deviceWidth, deviceHeight: 600 },
    },
    `S-${target}`,
  );
}

const chromeAcks = (browser: FakeBrowser) =>
  browser.called("Page.screencastFrameAck").length;

test("a viewer that acknowledges at once gets every frame, and Chrome is acked for each", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser);
  const fast = await flowViewer(hub, id(1), true);
  // The first screenshot is the tab's frame 1.
  await until(() => fast.got.length === 1);
  await fast.ack(1);
  await until(() => browser.called("Page.startScreencast").length > 0);
  for (let n = 2; n <= 6; n++) {
    chromeFrame(browser, id(1));
    await until(() => fast.got.includes(n));
    await fast.ack(n);
    await until(() => chromeAcks(browser) === n - 1);
  }
  expect(fast.got).toEqual([1, 2, 3, 4, 5, 6]);
  hub.stop();
});

test("a slow viewer has at most two frames on the way: the newest waits for its ack, Chrome waits for room", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser);
  const slow = await flowViewer(hub, id(1), true);
  await until(() => slow.got.length === 1);
  await until(() => browser.called("Page.startScreencast").length > 0);
  // Frame 1 (the screenshot) is unacknowledged; frame 2 fills the window.
  chromeFrame(browser, id(1));
  await until(() => slow.got.length === 2);
  await settle();
  expect(chromeAcks(browser)).toBe(0);
  // Chrome sends up to three frames without an ack: they wait in the hub,
  // the newest replacing the older.
  chromeFrame(browser, id(1));
  chromeFrame(browser, id(1));
  await settle();
  expect(slow.got).toEqual([1, 2]);
  expect(chromeAcks(browser)).toBe(0);
  // Room for one: the newest frame at once, frame 3 never.
  await slow.ack(1);
  expect(slow.got).toEqual([1, 2, 4]);
  expect(chromeAcks(browser)).toBe(0);
  // Done with all: Chrome may make frames for the room there is.
  await slow.ack(4);
  await until(() => chromeAcks(browser) === 2);
  // An ack of a frame it was never sent changes nothing.
  await slow.ack(99);
  await settle();
  expect(chromeAcks(browser)).toBe(2);
  hub.stop();
});

/** A slow viewer whose window filled while Chrome had three frames on the
 * way: what the page drew after them Chrome dropped. Each frame shows
 * another state of the page (its width). */
async function heldPage(browser: FakeBrowser) {
  const hub = await flowHub(browser);
  const slow = await flowViewer(hub, id(1), true);
  await until(() => slow.got.length === 1);
  const starts = () => browser.called("Page.startScreencast").length;
  await until(() => starts() === 1);
  /** Three frames with no ack between; the viewer is left with a full
   * window. */
  const hold = () => {
    for (let n = 0; n < 3; n++) chromeFrame(browser, id(1), 700 + n);
  };
  /** The viewer is done with all it gets, until nothing waits for it. */
  const catchUp = async () => {
    for (let done = 0; done !== slow.got.at(-1); ) {
      done = slow.got.at(-1) as number;
      await slow.ack(done);
    }
  };
  hold();
  return { hub, slow, starts, hold, catchUp };
}

test("a page that stops changing while Chrome waits for acks ends on its last state: the screencast starts again, once, and the same picture is not sent twice", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { hub, slow, starts, catchUp } = await heldPage(browser);
  // No refresh while Chrome waits: nobody has room for it.
  await settle(200);
  expect(starts()).toBe(1);
  await catchUp();
  expect(slow.got).toEqual([1, 2, 4]);
  // The acks brought no frame: the page is asked for its state.
  await until(() => starts() === 2);
  expect(browser.called("Page.stopScreencast")).toHaveLength(1);
  const [first, again] = browser.called("Page.startScreencast");
  expect(again?.params).toEqual(first?.params ?? {});
  // It is what the viewer has already: not sent, but Chrome is acked.
  const acked = chromeAcks(browser);
  chromeFrame(browser, id(1), 702);
  await until(() => chromeAcks(browser) === acked + 1);
  expect(slow.got).toEqual([1, 2, 4]);
  // The next change is sent, whatever it shows, and asks for nothing.
  chromeFrame(browser, id(1), 702);
  await until(() => slow.got.at(-1) === 5);
  await catchUp();
  await settle(1_300);
  expect(starts()).toBe(2);
  hub.stop();
});

test("a refresh brings the state Chrome dropped; the next one waits for its second, and a page that goes on changing needs none", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { hub, slow, starts, hold, catchUp } = await heldPage(browser);
  await catchUp();
  await until(() => starts() === 2);
  const at = performance.now();
  chromeFrame(browser, id(1), 799);
  await until(() => slow.got.at(-1) === 5);
  await catchUp();
  // Held again at once: asked again, but not before a second went by.
  hold();
  await catchUp();
  await settle(500);
  expect(starts()).toBe(2);
  await until(() => starts() === 3);
  expect(performance.now() - at).toBeGreaterThan(900);
  await settle(1_000);
  // Every ack brings a frame before the refresh is due.
  for (let n = 0; n < 6; n++) {
    hold();
    await catchUp();
    await settle(40);
  }
  chromeFrame(browser, id(1), 710);
  await catchUp();
  await settle(200);
  expect(starts()).toBe(3);
  hub.stop();
});

test("a page that changes a few times a second for ever is soon not restarted; once silent, it is asked as early as at first", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { hub, starts, hold, catchUp } = await heldPage(browser);
  await catchUp();
  // It paints every 250 ms, and the link holds Chrome each time.
  const paint = async (times: number) => {
    for (let n = 0; n < times; n++) {
      await settle(250);
      hold();
      await catchUp();
    }
  };
  await paint(14);
  const learned = starts();
  expect(learned).toBeLessThanOrEqual(3);
  await paint(8);
  expect(starts()).toBe(learned);
  // It stops: its last state still comes.
  await until(() => starts() === learned + 1);
  chromeFrame(browser, id(1), 799);
  await catchUp();
  await settle(1_400);
  hold();
  await catchUp();
  const at = performance.now();
  await until(() => starts() === learned + 2);
  expect(performance.now() - at).toBeLessThan(350);
  hub.stop();
}, 15_000);

test("a stop after uneven changes is asked for soon: only the last pauses count, not one long before", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { hub, starts, hold, catchUp } = await heldPage(browser);
  await catchUp();
  await until(() => starts() === 2);
  chromeFrame(browser, id(1), 799);
  await catchUp();
  // The page goes on after a pause of 600 ms, in small steps, then stops.
  await settle(600);
  for (let n = 0; n < 8; n++) {
    chromeFrame(browser, id(1), 700 + n);
    await catchUp();
    await settle(20);
  }
  expect(starts()).toBe(2);
  hold();
  await catchUp();
  const at = performance.now();
  await until(() => starts() === 3);
  expect(performance.now() - at).toBeLessThan(500);
  hub.stop();
});

test("a refresh Chrome refuses is tried again", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { hub, slow, starts, catchUp } = await heldPage(browser);
  browser.screencastFailures = 1;
  await catchUp();
  await until(() => starts() === 2);
  await until(() => starts() === 3, 3_000);
  chromeFrame(browser, id(1), 799);
  await until(() => slow.got.at(-1) === 5);
  await catchUp();
  await settle(2_200);
  expect(starts()).toBe(3);
  hub.stop();
});

test("a tab closed while the view opens cannot start a retry timer for its refused screencast", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser);
  const reply = Promise.withResolvers<void>();
  const method = "Network.enable";
  browser.holdReply = { method, until: reply.promise };
  browser.screencastFailures = 3;
  try {
    await flowViewer(hub, id(1), true);
    await until(() => browser.called(method).length === 1);
    // The viewer's hello asked for a screencast while watch still waited.
    expect(browser.called("Page.startScreencast")).toHaveLength(1);
    browser.emit("Target.targetDestroyed", { targetId: id(1) });
    reply.resolve();
    await settle(2_200);
    expect(browser.called("Page.startScreencast")).toHaveLength(1);
    expect(browser.called("Page.captureScreenshot")).toHaveLength(0);
  } finally {
    reply.resolve();
    hub.stop();
  }
});

test("a late first screenshot reaches only the tab still open", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const hub = await flowHub(browser);
  const reply = Promise.withResolvers<void>();
  const method = "Page.captureScreenshot";
  browser.holdReply = { method, until: reply.promise };
  try {
    const closed = await flowViewer(hub, id(1), true);
    const open = await flowViewer(hub, id(2), true);
    await until(() => browser.called(method).length === 2);
    browser.emit("Target.targetDestroyed", { targetId: id(1) });
    reply.resolve();
    await until(() => open.got.length === 1);
    expect(closed.got).toHaveLength(0);
  } finally {
    reply.resolve();
    hub.stop();
  }
});

test("a tab closed while Chrome stops the old screencast cannot restart it", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { hub, starts, catchUp } = await heldPage(browser);
  const reply = Promise.withResolvers<void>();
  const method = "Page.stopScreencast";
  browser.holdReply = { method, until: reply.promise };
  try {
    await catchUp();
    await until(() => browser.called(method).length === 1);
    browser.emit("Target.targetDestroyed", { targetId: id(1) });
    reply.resolve();
    await settle();
    expect(starts()).toBe(1);
  } finally {
    reply.resolve();
    hub.stop();
  }
});

test("a resize, another quality, the last viewer leaving, a closed tab and a lost browser take over a refresh that waits", async () => {
  // A resize or another quality starts its own screencast, whose first frame
  // is the page's state.
  for (const change of [
    { t: "size", width: 900, height: 600, dpr: 1 },
    { t: "picture", picture: "saver" },
  ] as const) {
    const browser = new FakeBrowser([tab(1)]);
    const { hub, slow, starts, catchUp } = await heldPage(browser);
    await catchUp();
    await hub.handle(id(1), slow.viewer, change);
    expect(starts()).toBe(2);
    await settle(250);
    expect(starts()).toBe(2);
    hub.stop();
  }
  for (const end of ["leave", "close", "lost"] as const) {
    const browser = new FakeBrowser([tab(1)]);
    const { hub, slow, starts, catchUp } = await heldPage(browser);
    await catchUp();
    if (end === "leave") hub.detach(id(1), slow.viewer);
    else if (end === "close")
      browser.emit("Target.targetDestroyed", { targetId: id(1) });
    else hub.stop();
    await settle(250);
    expect(starts()).toBe(1);
    hub.stop();
  }
});

test("a page that took another size is asked for its picture once the size stays, also when a late frame of the size before came", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser);
  const viewer = await flowViewer(hub, id(1), true);
  await until(() => viewer.got.length === 1);
  await viewer.ack(1);
  const starts = () => browser.called("Page.startScreencast").length;
  await until(() => starts() === 1);
  const resized = () => browser.emit("Page.frameResized", {}, `S-${id(1)}`);
  // Two sizes in a row (the Chat lets the tab go, the window takes the
  // person's size). Chrome draws the first late and the second never.
  resized();
  await settle(100);
  resized();
  chromeFrame(browser, id(1), 1360);
  await until(() => viewer.got.length === 2);
  await viewer.ack(2);
  await settle(120);
  expect(starts()).toBe(1);
  await until(() => starts() === 2);
  const [first, again] = browser.called("Page.startScreencast");
  expect(again?.params).toEqual(first?.params ?? {});
  chromeFrame(browser, id(1), 900);
  await until(() => viewer.got.length === 3);
  await viewer.ack(3);
  // Once for both, and never without a resize.
  await settle(400);
  expect(starts()).toBe(2);
  // Where Chrome did draw it, the same picture is not sent twice.
  resized();
  chromeFrame(browser, id(1), 640);
  await until(() => viewer.got.length === 4);
  await viewer.ack(4);
  await until(() => starts() === 3);
  const acked = chromeAcks(browser);
  chromeFrame(browser, id(1), 640);
  await until(() => chromeAcks(browser) === acked + 1);
  expect(viewer.got).toEqual([1, 2, 3, 4]);
  hub.stop();
});

test("a resize asks nothing of a tab nobody views, nor of one closed or lost meanwhile", async () => {
  for (const end of ["leave", "close", "lost"] as const) {
    const browser = new FakeBrowser([tab(1)]);
    const hub = await flowHub(browser);
    const viewer = await flowViewer(hub, id(1), true);
    await until(() => viewer.got.length === 1);
    const starts = () => browser.called("Page.startScreencast").length;
    await until(() => starts() === 1);
    const resized = () => browser.emit("Page.frameResized", {}, `S-${id(1)}`);
    resized();
    if (end === "leave") hub.detach(id(1), viewer.viewer);
    else if (end === "close")
      browser.emit("Target.targetDestroyed", { targetId: id(1) });
    else hub.stop();
    resized();
    await settle(300);
    expect(starts()).toBe(1);
    hub.stop();
  }
});

test("a viewer that never acknowledges holds the others for stallMs only, gets nothing past its window, and is back once it acks", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser, 300);
  const hung = await flowViewer(hub, id(1), true);
  const fast = await flowViewer(hub, id(1), true);
  await until(() => hung.got.length === 1 && fast.got.length === 1);
  await fast.ack(1);
  await until(() => browser.called("Page.startScreencast").length > 0);
  chromeFrame(browser, id(1));
  await until(() => fast.got.length === 2);
  await fast.ack(2);
  // The hung viewer's window is full: Chrome waits, for everyone.
  await settle(100);
  expect(chromeAcks(browser)).toBe(0);
  expect(hung.got).toEqual([1, 2]);
  // After stallMs it holds the others no longer.
  await until(() => chromeAcks(browser) === 1, 2_000);
  for (let n = 3; n <= 5; n++) {
    chromeFrame(browser, id(1));
    await until(() => fast.got.includes(n));
    await fast.ack(n);
    await until(() => chromeAcks(browser) === n - 1);
  }
  // It got nothing past its window meanwhile.
  expect(hung.got).toEqual([1, 2]);
  // Its ack brings the newest frame, and it holds Chrome again.
  await hung.ack(2);
  expect(hung.got).toEqual([1, 2, 5]);
  chromeFrame(browser, id(1));
  await until(() => fast.got.includes(6));
  await fast.ack(6);
  await until(() => hung.got.includes(6));
  await settle(100);
  expect(chromeAcks(browser)).toBe(4);
  hub.stop();
});

test("with every viewer stalled Chrome waits: nobody would see what it draws", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser, 100);
  const hung = await flowViewer(hub, id(1), true);
  await until(() => hung.got.length === 1);
  await until(() => browser.called("Page.startScreencast").length > 0);
  chromeFrame(browser, id(1));
  await until(() => hung.got.length === 2);
  await settle(400);
  expect(chromeAcks(browser)).toBe(0);
  hub.stop();
});

test("a page from before acknowledgements gets every frame, held by its socket's 1 MiB as before, and a viewer too far behind gets the newest once it drains", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser);
  let backlog = 0;
  const old = await flowViewer(hub, id(1), false, () => backlog);
  await until(() => old.got.length === 1);
  await until(() => browser.called("Page.startScreencast").length > 0);
  for (let n = 2; n <= 4; n++) {
    chromeFrame(browser, id(1));
    await until(() => chromeAcks(browser) === n - 1);
  }
  expect(old.got).toEqual([1, 2, 3, 4]);
  // 4 MiB waiting: no frame for it, and Chrome waits.
  backlog = 5 << 20;
  chromeFrame(browser, id(1));
  chromeFrame(browser, id(1));
  await settle();
  expect(old.got).toEqual([1, 2, 3, 4]);
  expect(chromeAcks(browser)).toBe(3);
  // Drained: the newest frame, and Chrome goes on.
  backlog = 0;
  hub.drained(id(1));
  expect(old.got).toEqual([1, 2, 3, 4, 6]);
  await until(() => chromeAcks(browser) === 5);
  hub.stop();
});

test("a viewer that leaves no longer holds Chrome; one that joins gets the newest frame at once, in its window", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const hub = await flowHub(browser);
  const slow = await flowViewer(hub, id(1), true);
  const fast = await flowViewer(hub, id(1), true);
  await until(() => slow.got.length === 1 && fast.got.length === 1);
  await fast.ack(1);
  await until(() => browser.called("Page.startScreencast").length > 0);
  chromeFrame(browser, id(1));
  await until(() => fast.got.length === 2);
  await fast.ack(2);
  await settle();
  expect(chromeAcks(browser)).toBe(0);
  hub.detach(id(1), slow.viewer);
  await until(() => chromeAcks(browser) === 1);
  // A viewer joining mid-stream: the newest frame, numbered.
  chromeFrame(browser, id(1));
  await until(() => fast.got.includes(3));
  const late = await flowViewer(hub, id(1), true);
  expect(late.got).toEqual([3]);
  // It counts in its window like any other: with one frame unacknowledged
  // it takes one more, then Chrome waits for it.
  await fast.ack(3);
  chromeFrame(browser, id(1));
  await until(() => late.got.includes(4) && fast.got.includes(4));
  await fast.ack(4);
  await settle();
  const before = chromeAcks(browser);
  chromeFrame(browser, id(1));
  await until(() => fast.got.includes(5));
  await fast.ack(5);
  await settle();
  expect(late.got).toEqual([3, 4]);
  expect(chromeAcks(browser)).toBe(before);
  await late.ack(4);
  expect(late.got).toEqual([3, 4, 5]);
  hub.stop();
});

test("each tab has its own frames: a pop-up's viewer that never acknowledges holds only the pop-up", async () => {
  const browser = new FakeBrowser([
    tab(1),
    tab(2, { openerId: id(1), canAccessOpener: true }),
  ]);
  const hub = await flowHub(browser);
  const page = await flowViewer(hub, id(1), true);
  const popup = await flowViewer(hub, id(2), true);
  await until(() => page.got.length === 1 && popup.got.length === 1);
  await page.ack(1);
  await until(() => browser.called("Page.startScreencast").length === 2);
  chromeFrame(browser, id(2));
  await until(() => popup.got.length === 2);
  for (let n = 2; n <= 4; n++) {
    chromeFrame(browser, id(1));
    await until(() => page.got.includes(n));
    await page.ack(n);
  }
  const acked = (target: string) =>
    browser
      .called("Page.screencastFrameAck")
      .filter((call) => call.sessionId === `S-${target}`).length;
  await until(() => acked(id(1)) === 3);
  expect(acked(id(2))).toBe(0);
  hub.stop();
});

// ---- Picture quality (F39's addendum of 2026-10-13) ----------------------------

test("one screencast serves the most demanding viewer: Standard asks for its size × dpr at 70, Data saver for two thirds of its CSS size at 40", () => {
  const viewer = (
    picture: "standard" | "saver",
    width: number,
    height: number,
    dpr: number,
  ) => ({ size: { width, height, dpr }, picture });
  expect(pictureFrames).toEqual({
    standard: { quality: 70 },
    saver: { scale: 2 / 3, quality: 40 },
  });
  expect(screencastFor([])).toBeNull();
  expect(screencastFor([{ size: null, picture: "saver" }])).toBeNull();
  expect(screencastFor([viewer("standard", 700, 500, 2)])).toEqual({
    width: 1400,
    height: 1000,
    quality: 70,
  });
  // Data saver: two thirds of the CSS size, whatever the device pixel
  // ratio, since Chrome draws at device scale 1.
  for (const dpr of [1, 2, 3])
    expect(screencastFor([viewer("saver", 900, 600, dpr)])).toEqual({
      width: 600,
      height: 400,
      quality: 40,
    });
  // Standard and Data saver: Standard's frames for both.
  expect(
    screencastFor([
      viewer("standard", 700, 500, 2),
      viewer("saver", 900, 600, 2),
    ]),
  ).toEqual({ width: 1400, height: 1000, quality: 70 });
  // A viewer that has not said its size asks for nothing yet.
  expect(
    screencastFor([
      viewer("saver", 900, 600, 1),
      { size: null, picture: "standard" },
    ]),
  ).toEqual({ width: 600, height: 400, quality: 40 });
  // Within the protocol's limits.
  expect(screencastFor([viewer("standard", 3000, 2000, 3)])).toEqual({
    width: 3840,
    height: 2400,
    quality: 70,
  });
});

test("viewers of one tab in Standard and Data saver get Standard's frames; Data saver alone, smaller frames at a lower quality", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const starts = () =>
    browser.called("Page.startScreencast").map((call) => call.params);
  const standard = await person(base, id(1));
  await until(() => standard.of("info").length > 0);
  standard.send({ t: "hello", width: 700, height: 500, dpr: 2, resize: true });
  await until(() => starts().length === 1);
  expect(starts()[0]).toEqual({
    format: "jpeg",
    quality: 70,
    maxWidth: 1400,
    maxHeight: 1000,
    everyNthFrame: 1,
  });
  const saver = await person(base, id(1));
  await until(() => saver.of("info").length > 0);
  saver.send({
    t: "hello",
    width: 900,
    height: 600,
    dpr: 2,
    resize: false,
    picture: "saver",
  });
  await settle(100);
  // Standard's frames serve both: nothing restarts.
  expect(starts()).toHaveLength(1);
  expect(browser.called("Page.stopScreencast")).toHaveLength(0);
  // The Standard viewer leaves: the screencast restarts once for Data saver.
  standard.socket.close();
  await until(() => starts().length === 2);
  expect(browser.called("Page.stopScreencast")).toHaveLength(1);
  expect(starts()[1]).toEqual({
    format: "jpeg",
    quality: 40,
    maxWidth: 600,
    maxHeight: 400,
    everyNthFrame: 1,
  });
  saver.socket.close();
});

test("a change of the picture quality restarts the screencast once; the same choice again changes nothing, and a hello without one is Standard", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const starts = () =>
    browser.called("Page.startScreencast").map((call) => call.params);
  const stops = () => browser.called("Page.stopScreencast").length;
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  // A page from before the choice says none: Standard.
  view.send({ t: "hello", width: 900, height: 600, dpr: 1, resize: true });
  await until(() => starts().length === 1);
  expect(starts()[0]).toMatchObject({
    quality: 70,
    maxWidth: 900,
    maxHeight: 600,
  });
  view.send({ t: "picture", picture: "saver" });
  await until(() => starts().length === 2);
  expect(stops()).toBe(1);
  expect(starts()[1]).toMatchObject({
    quality: 40,
    maxWidth: 600,
    maxHeight: 400,
  });
  view.send({ t: "picture", picture: "saver" });
  view.send({ t: "size", width: 900, height: 600, dpr: 1 });
  await settle(100);
  expect(starts()).toHaveLength(2);
  expect(stops()).toBe(1);
  view.send({ t: "picture", picture: "standard" });
  await until(() => starts().length === 3);
  expect(stops()).toBe(2);
  expect(starts()[2]).toMatchObject({
    quality: 70,
    maxWidth: 900,
    maxHeight: 600,
  });
  view.socket.close();
});

test("the first screenshot of a watched tab has the quality its viewers chose", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const { base } = await serve(browser);
  const shots = () =>
    browser.called("Page.captureScreenshot").map((call) => call.params);
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  // Watched before the page said anything: Standard's.
  await until(() => shots().length === 1);
  expect(shots()[0]).toEqual({ format: "jpeg", quality: 70 });
  view.send({
    t: "hello",
    width: 900,
    height: 600,
    dpr: 1,
    resize: true,
    picture: "saver",
  });
  await until(() => browser.called("Page.startScreencast").length === 1);
  // The browser comes back, and the tab is watched again for a viewer in
  // Data saver: its first screenshot and its screencast are Data saver's.
  browser.drop();
  await until(() => browser.connections >= 2 && shots().length === 2);
  expect(shots()[1]).toEqual({ format: "jpeg", quality: 40 });
  await until(() => browser.called("Page.startScreencast").length === 2);
  expect(browser.called("Page.startScreencast")[1]?.params).toMatchObject({
    quality: 40,
    maxWidth: 600,
    maxHeight: 400,
  });
  view.socket.close();
});

test("jpegSize reads a frame's size and refuses other bytes", () => {
  expect(jpegSize(jpeg)).toEqual({ width: 3, height: 2 });
  expect(jpegSize(Buffer.from("not a jpeg"))).toBeNull();
});

// ---- The extension (F39 point 7) ---------------------------------------------

test("the extension declines passkeys and leaves other credentials alone", async () => {
  const original: string[] = [];
  class CredentialsContainer {
    get(options: unknown) {
      original.push(`get ${JSON.stringify(options)}`);
      return Promise.resolve("password-credential");
    }
    create(options: unknown) {
      original.push(`create ${JSON.stringify(options)}`);
      return Promise.resolve("created");
    }
  }
  const PublicKeyCredential = {
    isUserVerifyingPlatformAuthenticatorAvailable: () => Promise.resolve(true),
    isConditionalMediationAvailable: () => Promise.resolve(true),
  };
  const scope = { CredentialsContainer, PublicKeyCredential, DOMException };
  new Function(
    "globalThis",
    "DOMException",
    browserExtensionFiles["webauthn.js"] as string,
  )(scope, DOMException);
  const container = new CredentialsContainer();
  const declined = await container
    .get({ publicKey: { challenge: new Uint8Array(1) } })
    .catch((error: DOMException) => error.name);
  expect(declined).toBe("NotAllowedError");
  expect(
    await container
      .create({ publicKey: {} })
      .catch((error: DOMException) => error.name),
  ).toBe("NotAllowedError");
  expect(await container.get({ password: true })).toBe("password-credential");
  expect(original).toEqual(['get {"password":true}']);
  expect(
    await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(),
  ).toBe(false);
  expect(await PublicKeyCredential.isConditionalMediationAvailable()).toBe(
    false,
  );
});

/** Runs one of the extension's scripts of the page's world against a scope
 * that stands for the page's globals. */
const runPageScript = (name: string, scope: object) =>
  new Function(
    "globalThis",
    "window",
    "DOMException",
    browserExtensionFiles[name] as string,
  )(scope, scope, DOMException);

const reason = (promise: Promise<unknown>) =>
  promise.then(
    (value) => ({ resolved: value }),
    (error: DOMException) => ({ name: error.name, message: error.message }),
  );

test("the extension declines payments through the browser: no payment app is ready and show() is refused", async () => {
  const original: string[] = [];
  class PaymentRequest {
    static securePaymentConfirmationAvailability() {
      original.push("spc");
      return Promise.resolve("available");
    }
    canMakePayment() {
      original.push("canMakePayment");
      return Promise.resolve(true);
    }
    hasEnrolledInstrument() {
      original.push("hasEnrolledInstrument");
      return Promise.resolve(true);
    }
    show() {
      original.push("show");
      return Promise.resolve({ methodName: "https://google.com/pay" });
    }
    abort() {
      original.push("abort");
      return Promise.resolve();
    }
  }
  runPageScript("payment.js", { PaymentRequest });
  const request = new PaymentRequest();
  expect(await request.canMakePayment()).toBe(false);
  expect(await request.hasEnrolledInstrument()).toBe(false);
  const shown = await reason(request.show());
  expect(shown).toMatchObject({ name: "NotSupportedError" });
  expect((shown as { message: string }).message).toContain(
    "Choose another way to pay",
  );
  expect(await PaymentRequest.securePaymentConfirmationAvailability()).toBe(
    "unavailable-feature-not-enabled",
  );
  // What does not open a window stays the browser's.
  await request.abort();
  expect(original).toEqual(["abort"]);
});

test("the extension's payment script adds nothing a browser does not have", () => {
  // No Payment Request at all: nothing to do, nothing thrown.
  expect(() => runPageScript("payment.js", {})).not.toThrow();
  // A browser without hasEnrolledInstrument or Secure Payment Confirmation
  // gets neither.
  class PaymentRequest {
    canMakePayment() {
      return Promise.resolve(true);
    }
    show() {
      return Promise.resolve({});
    }
  }
  runPageScript("payment.js", { PaymentRequest });
  expect("hasEnrolledInstrument" in PaymentRequest.prototype).toBe(false);
  expect("securePaymentConfirmationAvailability" in PaymentRequest).toBe(false);
});

/** What the window script reads of a key event. */
type KeyLike = {
  key: string;
  code: string;
  keyCode: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  preventDefault: () => void;
};

/** The page's globals as Chrome 156 has them, each recording what reached
 * the browser itself. */
function chromeGlobals() {
  const original: string[] = [];
  const listeners: {
    type: string;
    listener: (event: KeyLike) => void;
    capture: boolean;
  }[] = [];
  class MediaDevices {
    getDisplayMedia() {
      original.push("getDisplayMedia");
      return Promise.resolve("display");
    }
    getUserMedia() {
      original.push("getUserMedia");
      return Promise.resolve("camera");
    }
  }
  class CredentialsContainer {
    get(options: unknown) {
      original.push(`get ${JSON.stringify(options)}`);
      return Promise.resolve("credential");
    }
    create(options: unknown) {
      original.push(`create ${JSON.stringify(options)}`);
      return Promise.resolve("created");
    }
  }
  const DigitalCredential = {
    userAgentAllowsProtocol: (_protocol: string) => true,
  };
  class USB {
    requestDevice() {
      original.push("usb");
      return Promise.resolve("device");
    }
    getDevices() {
      original.push("usb getDevices");
      return Promise.resolve([]);
    }
  }
  class Serial {
    requestPort() {
      original.push("serial");
      return Promise.resolve("port");
    }
  }
  class HID {
    requestDevice() {
      original.push("hid");
      return Promise.resolve(["device"]);
    }
  }
  class Bluetooth {
    requestDevice() {
      original.push("bluetooth");
      return Promise.resolve("device");
    }
  }
  class EyeDropper {
    open() {
      original.push("eyedropper");
      return Promise.resolve({ sRGBHex: "#000000" });
    }
  }
  const scope = {
    print: () => original.push("print"),
    addEventListener: (
      type: string,
      listener: (event: KeyLike) => void,
      capture?: boolean,
    ) => listeners.push({ type, listener, capture: capture === true }),
    MediaDevices,
    CredentialsContainer,
    DigitalCredential,
    USB,
    Serial,
    HID,
    Bluetooth,
    EyeDropper,
  };
  return { original, listeners, scope };
}

test("the extension answers Chrome's windows over the page as a person's close, and leaves the rest to the browser", async () => {
  const { original, listeners, scope } = chromeGlobals();
  runPageScript("sheets.js", scope);
  const { MediaDevices, CredentialsContainer, USB, Serial, HID } = scope;
  const { Bluetooth, EyeDropper, DigitalCredential } = scope;

  // The print preview: print() does nothing.
  scope.print();

  // A screen to share is refused; a camera is the browser's (no window).
  const devices = new MediaDevices();
  expect(await reason(devices.getDisplayMedia())).toMatchObject({
    name: "NotAllowedError",
  });
  expect(await devices.getUserMedia()).toBe("camera");

  // A sign-in through an identity provider's button, FedCM's active mode
  // (once "button"), ends as when a person closes Chrome's dialog: Chrome 156
  // gives the page NetworkError "Error retrieving a token." then.
  const credentials = new CredentialsContainer();
  const provider = { configURL: "https://idp.example/fedcm.json" };
  for (const mode of ["active", "button"])
    expect(
      await reason(
        credentials.get({ identity: { mode, providers: [provider] } }),
      ),
    ).toEqual({ name: "NetworkError", message: "Error retrieving a token." });
  // FedCM's passive mode shows a corner that leaves the page usable: the
  // browser's.
  expect(await credentials.get({ identity: { providers: [provider] } })).toBe(
    "credential",
  );
  // A digital wallet is refused, both ways; a password stays the browser's.
  const digital = { digital: { requests: [] } };
  expect(await reason(credentials.get(digital))).toMatchObject({
    name: "NotAllowedError",
  });
  expect(await reason(credentials.create(digital))).toMatchObject({
    name: "NotAllowedError",
  });
  expect(DigitalCredential.userAgentAllowsProtocol("openid4vp-v1")).toBe(false);
  expect(await credentials.get({ password: true })).toBe("credential");

  // A device to choose: an empty choice, as when a person closes the
  // chooser. Devices already granted are the browser's.
  expect(await reason(new USB().requestDevice())).toMatchObject({
    name: "NotFoundError",
  });
  expect(await reason(new Serial().requestPort())).toMatchObject({
    name: "NotFoundError",
  });
  expect(await new HID().requestDevice()).toEqual([]);
  expect(await reason(new Bluetooth().requestDevice())).toMatchObject({
    name: "NotFoundError",
  });
  await new USB().getDevices();

  // The eyedropper: cancelled.
  expect(await reason(new EyeDropper().open())).toMatchObject({
    name: "AbortError",
  });

  expect(original).toEqual([
    "getUserMedia",
    `get ${JSON.stringify({ identity: { providers: [provider] } })}`,
    `get {"password":true}`,
    "usb getDevices",
  ]);
  expect(listeners.map(({ type, capture }) => ({ type, capture }))).toEqual([
    { type: "keydown", capture: true },
  ]);
});

test("the extension keeps Ctrl+P (and the view's Cmd+P) from Chrome's print preview, and every other key from nothing", () => {
  const { listeners, scope } = chromeGlobals();
  runPageScript("sheets.js", scope);
  const keydown = listeners.find(({ type }) => type === "keydown");
  // Bun has no KeyboardEvent: the fields the script reads, as Chrome sets
  // them, and the one method it calls.
  const press = (init: {
    key: string;
    code: string;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
  }) => {
    let prevented = false;
    keydown?.listener({
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      keyCode: init.code === "KeyP" ? 80 : 0,
      ...init,
      preventDefault: () => {
        prevented = true;
      },
    });
    return prevented;
  };
  expect(press({ key: "p", code: "KeyP", ctrlKey: true })).toBe(true);
  // With Shift, Chrome's system print dialog; another layout's letter on the
  // same key still has its code.
  expect(press({ key: "P", code: "KeyP", ctrlKey: true, shiftKey: true })).toBe(
    true,
  );
  expect(press({ key: "з", code: "KeyP", ctrlKey: true })).toBe(true);
  expect(press({ key: "p", code: "KeyP" })).toBe(false);
  expect(press({ key: "o", code: "KeyO", ctrlKey: true })).toBe(false);
  // AltGr is Ctrl+Alt on Linux: a character, not a shortcut.
  expect(press({ key: "p", code: "KeyP", ctrlKey: true, altKey: true })).toBe(
    false,
  );
});

test("the extension's passkey, payment and window scripts run together: each declines its own and leaves the others' to the browser", async () => {
  const { original, scope } = chromeGlobals();
  const page = { ...scope, PublicKeyCredential: undefined };
  runPageScript("webauthn.js", page);
  runPageScript("payment.js", page);
  runPageScript("sheets.js", page);
  const credentials = new scope.CredentialsContainer();
  expect(
    await reason(
      credentials.get({ publicKey: { challenge: new Uint8Array(1) } }),
    ),
  ).toMatchObject({ name: "NotAllowedError" });
  expect(
    await reason(
      credentials.get({ identity: { mode: "active", providers: [] } }),
    ),
  ).toMatchObject({ name: "NetworkError" });
  expect(await credentials.get({ password: true })).toBe("credential");
  expect(original).toEqual([`get {"password":true}`]);
});

test("the extension turns Chrome's own context menu off even when the page stops the event, and the page's own menu still opens", () => {
  // A small model of DOM dispatch on one target under the window: capture
  // listeners of the window first, then the target's, then the window's
  // bubbling listeners unless propagation was stopped.
  const windowCapture: ((event: Event) => void)[] = [];
  const windowBubble: ((event: Event) => void)[] = [];
  const window = {
    addEventListener: (
      type: string,
      listener: (event: Event) => void,
      capture?: boolean,
    ) => {
      if (type !== "contextmenu") return;
      (capture === true ? windowCapture : windowBubble).push(listener);
    },
  };
  new Function("window", browserExtensionFiles["menu.js"] as string)(window);
  let pageMenu = 0;
  const pageHandler = (event: Event) => {
    pageMenu += 1;
    event.stopPropagation();
  };
  const event = new Event("contextmenu", { bubbles: true, cancelable: true });
  let stopped = false;
  const stop = event.stopPropagation.bind(event);
  event.stopPropagation = () => {
    stopped = true;
    stop();
  };
  for (const listener of windowCapture) listener(event);
  pageHandler(event);
  if (!stopped) for (const listener of windowBubble) listener(event);
  expect(windowCapture).toHaveLength(1);
  expect(windowBubble).toHaveLength(0);
  expect(pageMenu).toBe(1);
  expect(event.defaultPrevented).toBe(true);
});

/** A stand-in for the `chrome` the extension's worker sees: tabs and windows
 * for the tab mover, the runtime's start events and every setting of
 * `chrome.privacy.services`, recording what the worker sets. */
function workerChrome(
  options: Readonly<{
    windows?: Map<number, { type: string; tabs: number }>;
  }> = {},
) {
  const moved: unknown[] = [];
  const set: { setting: string; details: unknown }[] = [];
  const listeners = {
    created: [] as ((tab: {
      id?: number;
      windowId?: number;
    }) => Promise<void>)[],
    startup: [] as (() => unknown)[],
    installed: [] as (() => unknown)[],
  };
  let failSet = false;
  const windows = options.windows ?? new Map();
  // What Chrome answers for the card setting after the worker asked for it:
  // by default the worker's own value, held by the extension.
  let effective: { value: unknown; levelOfControl: string } | "throws" = {
    value: false,
    levelOfControl: "controlled_by_this_extension",
  };
  const changed: ((details: {
    value: unknown;
    levelOfControl: string;
  }) => unknown)[] = [];
  const setting = (name: string) => ({
    set: async (details: unknown) => {
      if (failSet) throw new Error("the setting cannot be changed");
      set.push({ setting: name, details });
    },
    get: async () => {
      if (effective === "throws") throw new Error("unreadable");
      return effective;
    },
    onChange: {
      addListener: (fn: (typeof changed)[number]) => changed.push(fn),
    },
  });
  const chrome = {
    tabs: {
      onCreated: {
        addListener: (fn: (typeof listeners.created)[number]) =>
          listeners.created.push(fn),
      },
      query: async ({ windowId }: { windowId: number }) =>
        Array.from({ length: windows.get(windowId)?.tabs ?? 0 }),
    },
    windows: {
      get: async (windowId: number) => windows.get(windowId),
      create: async (options: unknown) => moved.push(options),
    },
    runtime: {
      onStartup: {
        addListener: (fn: () => unknown) => listeners.startup.push(fn),
      },
      onInstalled: {
        addListener: (fn: () => unknown) => listeners.installed.push(fn),
      },
    },
    privacy: {
      services: {
        autofillCreditCardEnabled: setting("autofillCreditCardEnabled"),
        autofillAddressEnabled: setting("autofillAddressEnabled"),
        passwordSavingEnabled: setting("passwordSavingEnabled"),
      },
    },
  };
  const run = () =>
    new Function(
      "chrome",
      browserExtensionFiles[browserExtensionWorker] as string,
    )(chrome);
  return {
    chrome,
    moved,
    set,
    listeners,
    run,
    failSets: () => {
      failSet = true;
    },
    answers: (answer: typeof effective) => {
      effective = answer;
    },
    changed,
  };
}

/** What the worker recorded of its last attempt (`lazurioPaymentCards`). */
const recorded = async () =>
  await (globalThis as { lazurioPaymentCards?: Promise<unknown> })
    .lazurioPaymentCards;

test("the extension moves a second tab of a window into a window of its own", async () => {
  const worker = workerChrome({
    windows: new Map([
      [1, { type: "normal", tabs: 2 }],
      [2, { type: "popup", tabs: 2 }],
      [3, { type: "normal", tabs: 1 }],
    ]),
  });
  worker.run();
  const [listener] = worker.listeners.created;
  await listener?.({ id: 10, windowId: 1 });
  await listener?.({ id: 11, windowId: 2 });
  await listener?.({ id: 12, windowId: 3 });
  expect(worker.moved).toEqual([{ tabId: 10, focused: false }]);
});

test("the extension turns Chrome's saving and filling of payment cards off at every start of its worker, and nothing else", async () => {
  const worker = workerChrome();
  worker.run();
  await settle();
  // At once when the worker runs: the first start after an update, before any
  // event, and every later wake of the worker.
  const off = {
    setting: "autofillCreditCardEnabled",
    details: { value: false },
  };
  expect(worker.set).toEqual([off]);
  // And on Chrome's start and the extension's install or update.
  expect(worker.listeners.startup).toHaveLength(1);
  expect(worker.listeners.installed).toHaveLength(1);
  await worker.listeners.startup[0]?.();
  await worker.listeners.installed[0]?.();
  expect(worker.set).toEqual([off, off, off]);
  // Passwords and addresses stay Chrome's: no other setting is touched.
  expect(new Set(worker.set.map(({ setting }) => setting))).toEqual(
    new Set(["autofillCreditCardEnabled"]),
  );
});

test("a setting Chrome refuses leaves the worker running: tabs still move", async () => {
  const worker = workerChrome({
    windows: new Map([[1, { type: "normal", tabs: 2 }]]),
  });
  worker.failSets();
  expect(() => worker.run()).not.toThrow();
  await settle();
  await worker.listeners.startup[0]?.();
  expect(worker.set).toEqual([]);
  await worker.listeners.created[0]?.({ id: 10, windowId: 1 });
  expect(worker.moved).toEqual([{ tabId: 10, focused: false }]);
  // A Chrome without chrome.privacy (no permission) is the same.
  const bare = workerChrome();
  (bare.chrome as { privacy?: unknown }).privacy = undefined;
  expect(() => bare.run()).not.toThrow();
  await settle();
  await bare.listeners.installed[0]?.();
});

// Pablo's review of #994: a refused or overridden setting is never taken for
// a protection. After asking, the worker reads back what Chrome applies and
// records it (`globalThis.lazurioPaymentCards`, which doctor awaits before its
// own read): protected only when the value is off and held by this extension.
test("the worker reads back the card setting Chrome applies and records it as protected only when it is off and held by the extension", async () => {
  try {
    const worker = workerChrome();
    worker.run();
    expect(await recorded()).toEqual({
      protected: true,
      value: false,
      levelOfControl: "controlled_by_this_extension",
    });
    // A policy or another extension wins over the extension's value.
    for (const answer of [
      { value: true, levelOfControl: "not_controllable" },
      { value: true, levelOfControl: "controlled_by_other_extensions" },
      { value: false, levelOfControl: "controlled_by_other_extensions" },
      { value: false, levelOfControl: "controllable_by_this_extension" },
    ]) {
      const other = workerChrome();
      other.answers(answer);
      other.run();
      expect(await recorded()).toEqual({ protected: false, ...answer });
    }
    // A refused setting is read back as well, never assumed.
    const refused = workerChrome();
    refused.failSets();
    refused.answers({
      value: true,
      levelOfControl: "controllable_by_this_extension",
    });
    refused.run();
    expect(await recorded()).toEqual({
      protected: false,
      value: true,
      levelOfControl: "controllable_by_this_extension",
    });
    // Unreadable, or no chrome.privacy at all.
    const unreadable = workerChrome();
    unreadable.answers("throws");
    unreadable.run();
    expect(await recorded()).toEqual({
      protected: false,
      reason: "unreadable",
    });
    const bare = workerChrome();
    (bare.chrome as { privacy?: unknown }).privacy = undefined;
    bare.run();
    expect(await recorded()).toEqual({
      protected: false,
      reason: "no-setting",
    });
  } finally {
    delete (globalThis as { lazurioPaymentCards?: unknown })
      .lazurioPaymentCards;
  }
});

test("when another holder lets go of the card setting, the worker takes it back; its own change sets nothing again", async () => {
  try {
    const worker = workerChrome();
    worker.run();
    await settle();
    expect(worker.set).toHaveLength(1);
    expect(worker.changed).toHaveLength(1);
    const [onChange] = worker.changed;
    // Its own value, held: nothing to do (no loop on its own change).
    await onChange?.({
      value: false,
      levelOfControl: "controlled_by_this_extension",
    });
    // A policy or another extension holds it: nothing the extension can do,
    // and its record says so (measured: a worker that started before another
    // extension turned saving on still recorded its own success).
    await onChange?.({ value: true, levelOfControl: "not_controllable" });
    await settle();
    expect(worker.set).toHaveLength(1);
    expect(await recorded()).toEqual({
      protected: false,
      value: true,
      levelOfControl: "not_controllable",
    });
    // Another extension or a policy let go: the extension takes it back.
    await onChange?.({
      value: true,
      levelOfControl: "controllable_by_this_extension",
    });
    await settle();
    expect(worker.set).toHaveLength(2);
    expect(await recorded()).toMatchObject({ protected: true });
  } finally {
    delete (globalThis as { lazurioPaymentCards?: unknown })
      .lazurioPaymentCards;
  }
});

test("a changed worker comes with a new file name and a new version, which Chrome needs to run it in a profile that ran the earlier one", () => {
  const current = browserExtensionWorkerOf(
    browserExtensionFiles[browserExtensionWorker] as string,
  );
  expect(current.file).toBe(browserExtensionWorker);
  expect(current.file).toMatch(/^background-[0-9a-f]{12}\.js$/);
  // A version Chrome accepts: up to four integers 0–65535, no leading zero.
  const valid = /^(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){0,3}$/;
  expect(current.version).toMatch(valid);
  for (const part of current.version.split("."))
    expect(Number(part)).toBeLessThanOrEqual(65535);
  // One character more: another name and another version.
  const changed = browserExtensionWorkerOf(
    `${browserExtensionFiles[browserExtensionWorker]}\n`,
  );
  expect(changed.file).not.toBe(current.file);
  expect(changed.version).not.toBe(current.version);
  expect(changed.version).toMatch(valid);
  // The same text: the same name and version, so an unchanged release never
  // registers the worker again.
  expect(
    browserExtensionWorkerOf(
      browserExtensionFiles[browserExtensionWorker] as string,
    ),
  ).toEqual(current);
});

test("the extension is written next to the profile and only when it differs", async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "extension-")));
  expect(await writeBrowserExtension(root)).toBe(true);
  expect(await writeBrowserExtension(root)).toBe(false);
  const manifest = JSON.parse(
    await readFile(
      join(root, ".local/share/lazurio-browser/extension/manifest.json"),
      "utf8",
    ),
  ) as {
    version: string;
    permissions?: unknown;
    background: { service_worker: string };
    content_scripts: { js: string[]; world?: string; run_at: string }[];
  };
  // One permission, for Chrome's card setting (F39's addendum of 2026-11-15).
  expect(manifest.permissions).toEqual(["privacy"]);
  // The worker the manifest names is this release's, at its version.
  expect(manifest.background).toEqual({
    service_worker: browserExtensionWorker,
  });
  expect(manifest.version).toBe(
    browserExtensionWorkerOf(
      browserExtensionFiles[browserExtensionWorker] as string,
    ).version,
  );
  // The passkey, payment and window scripts run in the page's world before
  // the page, in every frame: also one made from a blob: or data: address,
  // where a page can print or pay as well (measured on Chrome 156: such a
  // frame printed without the fallback).
  expect(manifest.content_scripts[0]).toMatchObject({
    js: ["webauthn.js", "payment.js", "sheets.js"],
    world: "MAIN",
    run_at: "document_start",
    all_frames: true,
    match_about_blank: true,
    match_origin_as_fallback: true,
  });
  // The menu script runs in the extension's own world, at the start too.
  expect(manifest.content_scripts[1]).toMatchObject({
    js: ["menu.js"],
    run_at: "document_start",
    all_frames: true,
    match_origin_as_fallback: true,
  });
  expect(manifest.content_scripts[1]?.world).toBeUndefined();
  // Every script the manifest names is written.
  expect(manifest.content_scripts.flatMap(({ js }) => js).sort()).toEqual(
    Object.keys(browserExtensionFiles)
      .filter((name) => name.endsWith(".js") && name !== browserExtensionWorker)
      .sort(),
  );
});

test("an earlier release's worker is removed; nothing else in the directory is", async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "extension-")));
  const directory = join(root, ".local/share/lazurio-browser/extension");
  await mkdir(directory, { recursive: true });
  // What a release before F39's addendum of 2026-11-15 left, and the worker
  // of another release since.
  await writeFile(join(directory, "background.js"), "// earlier\n");
  await writeFile(join(directory, "background-0123456789ab.js"), "// other\n");
  await writeFile(join(directory, "notes.txt"), "kept\n");
  expect(await writeBrowserExtension(root)).toBe(true);
  expect((await readdir(directory)).sort()).toEqual(
    [...Object.keys(browserExtensionFiles), "notes.txt"].sort(),
  );
  // Nothing left to remove or write: unchanged.
  expect(await writeBrowserExtension(root)).toBe(false);
});

test("serve takes exactly a loopback port and an origin", () => {
  expect(parseServeArgs(["--port", "4848", "--origin", origin])).toEqual({
    port: 4848,
    origin,
  });
  expect(
    parseServeArgs(["--port", "4848", "--origin", `${origin}/`]),
  ).toBeNull();
  expect(parseServeArgs(["--port", "0", "--origin", origin])).toBeNull();
  expect(parseServeArgs(["--port", "4848"])).toBeNull();
  expect(parseServeArgs(["--port", "4848", "--origin", "ftp://x"])).toBeNull();
  expect(
    parseServeArgs(["extra", "--port", "4848", "--origin", origin]),
  ).toBeNull();
});

// ---- Sleeping tabs (decision F57) ---------------------------------------------

/** The running service's hub, read anew each time. */
const hubNow = () => service?.hub;
const factsOf = (n: number) =>
  hubNow()
    ?.list()
    .find((facts) => facts.id === id(n));
const asleep = (n: number) => factsOf(n)?.sleeping !== undefined;
const pageClosed = (browser: FakeBrowser) =>
  browser.called("Page.close").map((call) => call.sessionId);
/** The window the browser opened at an address (the fake's new targets). */
const opened = (browser: FakeBrowser, url: string) =>
  [...browser.targets.values()].find(
    (target) =>
      target.url === url && Number.parseInt(target.targetId, 16) >= 100,
  )?.targetId;

test("a held tab nobody views and no agent uses sleeps after the idle time: its page closes, and every list keeps it by its id", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a", title: "A" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  const { writes } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 200,
    unviewedGraceMs: 60_000,
    holders: { launchpad: [id(1)] },
  });
  await until(() => asleep(1));
  // Asked to close through the page, so its `beforeunload` may object;
  // never closed as a tab that ends.
  expect(pageClosed(browser)).toEqual([`S-${id(1)}`]);
  expect(closedTargets(browser)).toEqual([]);
  expect(browser.targets.has(id(1))).toBe(false);
  expect(factsOf(1)).toMatchObject({
    url: "https://example.com/a",
    title: "A",
    holders: [{ strip: "launchpad" }],
    agents: [],
    viewers: 0,
    grace: null,
    sleeping: { reason: "idle" },
  });
  // The list of live tabs keeps it, so no app lets go of it.
  await settle(120);
  expect(writes.at(-1)).toContain(id(1));
  // A tab nothing holds is F47's to end, never put to sleep.
  expect(factsOf(2)?.sleeping).toBeUndefined();
  expect(browser.targets.has(id(2))).toBe(true);
  // A sleeping tab has no renderer, so no heap.
  const listed = await service?.hub.listWithHeap();
  expect(listed?.find((facts) => facts.id === id(1))?.heap).toBeNull();
});

test("a tab someone views never sleeps; a view whose page is hidden keeps it no longer, and showing the page wakes it in place", async () => {
  const browser = new FakeBrowser([tab(1, { url: "https://example.com/a" })]);
  const { base } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 150,
    holders: { launchpad: [id(1)] },
  });
  const view = await person(base, id(1));
  view.send({
    t: "hello",
    width: 800,
    height: 600,
    dpr: 1,
    resize: true,
    acks: true,
    visible: true,
  });
  await settle(500);
  expect(pageClosed(browser)).toEqual([]);
  // The person's browser hides the page: it sleeps, and the socket waits.
  view.send({ t: "visible", visible: false });
  await until(() => asleep(1));
  expect(view.of("closed")).toEqual([]);
  await settle(100);
  expect(opened(browser, "https://example.com/a")).toBeUndefined();
  // Shown again: the tab opens at its address, in a window of its own at
  // the person's size, under the same id.
  const before = view.messages.length;
  const since = () => view.messages.slice(before);
  view.send({ t: "visible", visible: true });
  await until(() => opened(browser, "https://example.com/a") !== undefined);
  expect(browser.called("Target.createTarget").at(-1)?.params).toEqual({
    url: "https://example.com/a",
    newWindow: true,
    width: 800,
    height: 600,
  });
  await until(() => factsOf(1) !== undefined && !asleep(1));
  await until(() =>
    since().some(
      (m) => "t" in m && m.t === "browser" && m.state === "connected",
    ),
  );
  await until(() => since().some((m) => "frame" in m));
  expect(view.of("closed")).toEqual([]);
});

test("an agent's tab never sleeps under its hands: while its daemon runs, an idle time after, and while its page has input nobody viewed", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  // id(2): an agent drives it over its own DevTools connection (T3 Code's
  // browser tools): its page has input all the time.
  browser.inputAgo.set(id(2), 0);
  const { setHolds } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 300,
    working: [id(1)],
    holders: { launchpad: [id(1), id(2)] },
  });
  await settle(800);
  expect(pageClosed(browser)).toEqual([]);
  // id(1)'s agent stopped: its daemon ended, its binding stays. It sleeps
  // only an idle time after the hub last saw the daemon.
  const stopped = Date.now();
  setHolds({ idle: [id(1)], holders: { launchpad: [id(1), id(2)] } });
  await until(() => pageClosed(browser).length > 0);
  expect(Date.now() - stopped).toBeGreaterThanOrEqual(200);
  expect(pageClosed(browser)).toEqual([`S-${id(1)}`]);
  // id(2)'s agent stops too: an idle time after its last input it sleeps.
  browser.inputAgo.delete(id(2));
  await until(() => asleep(2));
});

test("a tab with unsaved input stays awake: a changed focused field, or a beforeunload that objects; the list says so, and it is asked again an idle time later", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  browser.unsaved.add(id(1));
  browser.beforeUnload.add(id(2));
  await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 300,
    holders: { launchpad: [id(1), id(2)] },
  });
  await until(() => browser.called("Page.handleJavaScriptDialog").length > 0);
  // The hub answers "stay" itself: nobody views the page.
  expect(browser.called("Page.handleJavaScriptDialog")).toEqual([
    {
      method: "Page.handleJavaScriptDialog",
      params: { accept: false },
      sessionId: `S-${id(2)}`,
    },
  ]);
  // id(1) was never asked to close: its focused field speaks first.
  expect(pageClosed(browser)).toEqual([`S-${id(2)}`]);
  await settle(50);
  for (const n of [1, 2]) {
    expect(browser.targets.has(id(n))).toBe(true);
    expect(factsOf(n)?.sleeping).toBeUndefined();
    expect(Date.parse(String(factsOf(n)?.unsaved))).toBeGreaterThan(0);
  }
  // Not asked again before another idle time.
  await settle(150);
  expect(pageClosed(browser)).toEqual([`S-${id(2)}`]);
  // Saved: it sleeps on a later beat.
  browser.unsaved.delete(id(1));
  await until(() => asleep(1));
  expect(factsOf(1)?.unsaved).toBeUndefined();
});

test("viewing a tab that sleeps opens its address again under the same id; the lists name it by that id, and its viewer works in it", async () => {
  const address = "https://example.com/a?x=1#top";
  const browser = new FakeBrowser([tab(1, { url: address, title: "A" })]);
  const { base, writes } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 150,
    holders: { launchpad: [id(1)] },
  });
  await until(() => asleep(1));
  const view = await person(base, id(1));
  // At once the tab's address and title, from its tombstone.
  await until(() => view.of("info").length > 0);
  expect(view.of("info")[0]).toMatchObject({
    url: address,
    title: "A",
    loading: true,
  });
  await until(() => opened(browser, address) !== undefined);
  const woken = opened(browser, address) as string;
  await until(() => view.of("browser").some((m) => m.state === "connected"));
  // One tab, by its id; the new target's id is in no list of tabs but the
  // list of live tabs, which names both.
  expect(service?.hub.list().map((facts) => facts.id)).toEqual([id(1)]);
  expect(factsOf(1)).toMatchObject({
    viewers: 1,
    holders: [{ strip: "launchpad" }],
  });
  await until(
    () =>
      (writes.at(-1) ?? []).includes(id(1)) &&
      (writes.at(-1) ?? []).includes(woken),
  );
  // Its input goes to the new window.
  view.send({
    t: "mouse",
    type: "mousePressed",
    x: 10,
    y: 10,
    button: "left",
    buttons: 1,
    clickCount: 1,
    modifiers: 0,
  });
  await until(() =>
    browser
      .called("Input.dispatchMouseEvent")
      .some((call) => call.sessionId === `S-${woken}`),
  );
  // Its view, left, keeps it awake no longer than any other: held, it stays.
  view.socket.close();
  await settle(100);
  expect(browser.targets.has(woken)).toBe(true);
});

test("a tab that sleeps ends when nothing holds it after the grace of Vrátit; a hold within it keeps it, and Zavřít ends it for everyone with Vrátit", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  const { base, setHolds, writes } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 150,
    releaseGraceMs: 250,
    holders: { launchpad: [id(1), id(2)] },
  });
  await until(() => asleep(1) && asleep(2));
  // The thread lets go of id(1): its tombstone counts the grace down, and a
  // hold within it keeps it.
  setHolds({ holders: { launchpad: [id(2)] } });
  await until(() => factsOf(1)?.grace?.kind === "release");
  setHolds({ holders: { launchpad: [id(1), id(2)] } });
  await until(() => factsOf(1)?.grace === null);
  await settle(350);
  expect(asleep(1)).toBe(true);
  // Let go again: it ends, and the list of live tabs drops it.
  setHolds({ holders: { launchpad: [id(2)] } });
  await until(() => service?.hub.hasTab(id(1)) === false);
  await until(() => !(writes.at(-1) ?? [id(1)]).includes(id(1)));
  // Zavřít for everyone, and Vrátit within its grace.
  const ask = (action: string) =>
    loopback(base, `/.lazurio/tabs/${id(2)}/${action}`, { method: "POST" });
  expect((await ask("close")).status).toBe(202);
  expect(factsOf(2)?.closing).not.toBeNull();
  expect(await ask("restore")).toEqual({
    status: 200,
    body: { restored: true },
  });
  await settle(350);
  expect(asleep(2)).toBe(true);
  expect((await ask("close")).status).toBe(202);
  await until(() => service?.hub.hasTab(id(2)) === false);
  expect((await ask("restore")).status).toBe(404);
});

test("Uspat and Probudit on loopback: never a tab someone views or an agent works in, nor one with unsaved input or no address to open again", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
    tab(3, { url: "https://example.com/c" }),
    tab(4, { url: "about:blank" }),
  ]);
  browser.unsaved.add(id(3));
  const { base } = await serve(browser, {
    working: [id(2)],
    holders: { launchpad: [id(1), id(2), id(3), id(4)] },
  });
  const view = await person(base, id(1));
  await until(() => view.of("info").length > 0);
  const ask = (n: number, action: string) =>
    loopback(base, `/.lazurio/tabs/${id(n)}/${action}`, { method: "POST" });
  expect(await ask(1, "sleep")).toEqual({
    status: 409,
    body: { error: "viewed" },
  });
  expect(await ask(2, "sleep")).toEqual({
    status: 409,
    body: { error: "agent" },
  });
  expect(await ask(3, "sleep")).toEqual({
    status: 409,
    body: { error: "unsaved" },
  });
  expect(await ask(4, "sleep")).toEqual({
    status: 409,
    body: { error: "not-sleepable" },
  });
  expect((await ask(77, "sleep")).status).toBe(404);
  expect((await ask(77, "wake")).status).toBe(404);
  expect(pageClosed(browser)).toEqual([]);
  // Nobody views it now: Uspat puts it to sleep, at once.
  view.socket.close();
  await until(() => factsOf(1)?.viewers === 0);
  expect(await ask(1, "sleep")).toEqual({
    status: 200,
    body: { sleeping: true },
  });
  expect(factsOf(1)?.sleeping?.reason).toBe("asked");
  expect(await ask(1, "sleep")).toEqual({
    status: 200,
    body: { sleeping: true },
  });
  // Probudit opens it again under its id and answers once it is there.
  expect(await ask(1, "wake")).toEqual({ status: 200, body: { awake: true } });
  expect(factsOf(1)?.sleeping).toBeUndefined();
  expect(opened(browser, "https://example.com/a")).toBeDefined();
  // An awake tab is awake.
  expect(await ask(2, "wake")).toEqual({ status: 200, body: { awake: true } });
  // Probudit is no agent's doing: Uspat puts it to sleep again at once.
  expect(await ask(1, "sleep")).toEqual({
    status: 200,
    body: { sleeping: true },
  });
});

test("no duplicate opens: a strip's tab that shows the address already, but for its fragment, is that tab, awake or asleep; another strip, or another query, gets a tab of its own", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://vault.example.com/#/vault" }),
    tab(2, { url: "https://search.example.com/search?q=first" }),
  ]);
  const { base } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 300,
    holders: { launchpad: [id(1)], "t3-a": [id(2)] },
  });
  const open = (url: string, strip: string | null) =>
    loopback(base, "/.lazurio/tabs", { method: "POST", body: { url, strip } });
  // The same address for the same strip: that tab, not a new window.
  expect(await open("https://vault.example.com/#/vault", "launchpad")).toEqual({
    status: 200,
    body: { id: id(1), view: `${origin}/t/${id(1)}`, reused: true },
  });
  // Another fragment is the same page: that tab, as it is.
  expect(
    (await open("https://vault.example.com/#/send", "launchpad")).body,
  ).toMatchObject({
    id: id(1),
    reused: true,
  });
  expect(browser.called("Target.createTarget")).toEqual([]);
  // Another strip gets a tab of its own.
  const elsewhere = await open("https://vault.example.com/#/vault", "t3-b");
  expect(elsewhere.status).toBe(201);
  expect(elsewhere.body.id).not.toBe(id(1));
  // The same strip asks again for its new tab, which its app has not
  // recorded yet: that tab.
  expect(
    (await open("https://vault.example.com/#/vault", "t3-b")).body.id,
  ).toBe(elsewhere.body.id);
  // Another query is another page: the agent's next search gets a tab of
  // its own, and its previous one is never moved.
  const next = await open("https://search.example.com/search?q=second", "t3-a");
  expect(next.status).toBe(201);
  expect(next.body.id).not.toBe(id(2));
  expect(browser.called("Page.navigate")).toEqual([]);
  // A page for the person that nothing holds (`lazurio browser link
  // --url`), twice: one tab.
  const link = await open("https://docs.example.com/guide?a=1", null);
  expect(link.status).toBe(201);
  expect(
    (await open("https://docs.example.com/guide?a=1", null)).body,
  ).toMatchObject({
    id: link.body.id,
    reused: true,
  });
  // Asleep, the strip's tab is reused and wakes at its own address.
  await until(() => asleep(1));
  expect(
    (await open("https://vault.example.com/", "launchpad")).body,
  ).toMatchObject({
    id: id(1),
    reused: true,
  });
  expect(factsOf(1)).toMatchObject({
    url: "https://vault.example.com/#/vault",
    sleeping: { reason: "idle" },
  });
  expect(browser.called("Page.navigate")).toEqual([]);
});

test("a restart of the view keeps the tabs that sleep and the woken tabs' ids; a restarted browser keeps none of them", async () => {
  let written: string | null = null;
  const sleepState: HubSeams["sleepState"] = {
    read: async () => written,
    write: async (text) => {
      written = text;
    },
  };
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  browser.browserId = "browser-one";
  await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 300,
    holders: { launchpad: [id(1), id(2)] },
    sleepState,
  });
  await until(() => asleep(1) && asleep(2));
  // id(2) woke and is awake under its id.
  expect(await service?.hub.wakeTab(id(2))).toBe(true);
  const woken = opened(browser, "https://example.com/b") as string;
  await until(() => written?.includes(woken) === true);
  await service?.stop();
  service = undefined;
  if (root) await rm(root, { recursive: true, force: true });
  // The view restarts; the browser runs on.
  browser.drop();
  await serve(browser, {
    holdsEveryMs: 60_000,
    holders: { launchpad: [id(1), id(2)] },
    sleepState,
  });
  expect(factsOf(1)?.sleeping?.reason).toBe("idle");
  expect(factsOf(2)?.sleeping).toBeUndefined();
  expect(
    hubNow()
      ?.list()
      .map((facts) => facts.id)
      .sort(),
  ).toEqual([id(1), id(2)].sort());
  expect(hubNow()?.hasTab(woken)).toBe(true);
  // The browser restarts: no tab of it comes back, asleep or awake.
  browser.drop();
  browser.browserId = "browser-two";
  browser.targets.delete(woken);
  await until(() => hubNow()?.ready === true && !asleep(1));
  await until(() => hubNow()?.hasTab(id(1)) === false);
  expect(hubNow()?.hasTab(id(2))).toBe(false);
});

test("a tab a T3 Code thread holds never sleeps, by the idle rule or by Uspat, until T3 Code reports its tools' activity", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  // id(1): a thread's tab, which its tools may read without input; also in
  // the Launchpad's strip. id(2): only the Launchpad's.
  const { base } = await serve(browser, {
    holdsEveryMs: 30,
    idleSleepMs: 150,
    holders: { "t3-a": [id(1)], launchpad: [id(1), id(2)] },
  });
  await until(() => asleep(2));
  await settle(400);
  expect(asleep(1)).toBe(false);
  expect(pageClosed(browser)).toEqual([`S-${id(2)}`]);
  expect(
    await loopback(base, `/.lazurio/tabs/${id(1)}/sleep`, { method: "POST" }),
  ).toEqual({ status: 409, body: { error: "agent" } });
  expect(pageClosed(browser)).toEqual([`S-${id(2)}`]);
});

test("an agent that comes while the hub looks keeps the tab awake: the last check and the close are one step", async () => {
  const browser = new FakeBrowser([tab(1, { url: "https://example.com/a" })]);
  const { base, setHolds } = await serve(browser, {
    holders: { launchpad: [id(1)] },
  });
  const ask = () =>
    loopback(base, `/.lazurio/tabs/${id(1)}/sleep`, { method: "POST" });
  // The agent binds while the page answers about unsaved input.
  browser.onUnsavedRead = () => {
    browser.onUnsavedRead = null;
    setHolds({ working: [id(1)], holders: { launchpad: [id(1)] } });
  };
  expect(await ask()).toEqual({ status: 409, body: { error: "agent" } });
  expect(pageClosed(browser)).toEqual([]);
  expect(browser.targets.has(id(1))).toBe(true);
});

test("a binding the watch reports during the last read of the holds, which that read does not show yet, keeps the tab awake", async () => {
  const browser = new FakeBrowser([tab(1, { url: "https://example.com/a" })]);
  const plain = holdsOf({ holders: { launchpad: [id(1)] } });
  let arm = false;
  let report = () => {};
  const served = await serve(browser, {
    holds: async () => {
      if (arm) {
        arm = false;
        // The agent's binding lands now; the files read a moment ago.
        report();
      }
      return plain;
    },
  });
  report = served.refresh;
  const ask = () =>
    loopback(served.base, `/.lazurio/tabs/${id(1)}/sleep`, { method: "POST" });
  arm = true;
  expect(await ask()).toEqual({ status: 409, body: { error: "busy" } });
  expect(pageClosed(browser)).toEqual([]);
  // Nothing changes while it looks again: it sleeps.
  await settle(150);
  expect(await ask()).toEqual({ status: 200, body: { sleeping: true } });
  expect(pageClosed(browser)).toEqual([`S-${id(1)}`]);
});

test("an agent that binds while the page closes wakes the tab at once under its id", async () => {
  const browser = new FakeBrowser([tab(1, { url: "https://example.com/a" })]);
  const { base, setHolds } = await serve(browser, {
    holders: { launchpad: [id(1)] },
  });
  browser.onPageClose = () => {
    browser.onPageClose = null;
    setHolds({ working: [id(1)], holders: { launchpad: [id(1)] } });
  };
  expect(
    await loopback(base, `/.lazurio/tabs/${id(1)}/sleep`, { method: "POST" }),
  ).toEqual({ status: 200, body: { sleeping: true } });
  await until(() => opened(browser, "https://example.com/a") !== undefined);
  await until(() => factsOf(1) !== undefined && !asleep(1));
  expect(factsOf(1)?.agents).toEqual([`codex-${id(1).slice(-4)}`]);
});

test("two opens of the same address for the same strip at once give one tab: the second is reused", async () => {
  const browser = new FakeBrowser();
  const { base } = await serve(browser);
  const hub = hubNow();
  if (hub === undefined) throw new Error("no hub");
  const [first, second] = await Promise.all([
    hub.openTab("https://example.com/same?x=1", "launchpad"),
    hub.openTab("https://example.com/same?x=1#here", "launchpad"),
  ]);
  expect(first?.id).toBeDefined();
  expect(second?.id).toBe(first?.id);
  expect([first?.reused, second?.reused]).toEqual([false, true]);
  expect(browser.called("Target.createTarget")).toHaveLength(1);
  // Through the loopback request too, and another strip still gets its own.
  const ask = (strip: string) =>
    loopback(base, "/.lazurio/tabs", {
      method: "POST",
      body: { url: "https://example.com/other", strip },
    });
  const answers = await Promise.all([ask("launchpad"), ask("launchpad")]);
  expect(answers.map((a) => a.status).sort()).toEqual([200, 201]);
  expect(answers[0]?.body.id).toBe(answers[1]?.body.id);
  expect((await ask("t3-z")).body.id).not.toBe(answers[0]?.body.id);
  expect(browser.called("Target.createTarget")).toHaveLength(3);
});

// ---- The pressure rule (decision F57 point 6) ---------------------------------

/** A pressure source the test turns, as the hub reads it on its beat. */
function pressureGauge() {
  const gauge = {
    reading: { some: 0, available: 0.5 } as {
      some: number | null;
      available: number | null;
    },
  };
  return { gauge, read: async () => gauge.reading };
}

test("under pressure the hub puts one tab to sleep at a time: first one nothing holds, then held ones least recently used, one with unsaved input last and only if its page lets it; never one someone views, an agent works in or a T3 Code thread holds", async () => {
  const browser = new FakeBrowser(
    [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
      tab(n, { url: `https://example.com/${n}` }),
    ),
  );
  // id(4) and id(5) have unsaved input; id(5)'s `beforeunload` objects.
  browser.unsaved.add(id(4));
  browser.unsaved.add(id(5));
  browser.beforeUnload.add(id(5));
  const closedAt = new Map<string, number>();
  browser.onPageClose = (target) => closedAt.set(target, Date.now());
  const { gauge, read } = pressureGauge();
  const { base, logs } = await serve(browser, {
    unviewedGraceMs: 60_000,
    // id(1): nothing holds it. id(7): an agent works in it. id(8): a T3
    // Code thread's.
    working: [id(7)],
    holders: {
      launchpad: [id(2), id(3), id(4), id(5), id(6), id(7)],
      "t3-a": [id(8)],
    },
    pressure: read,
    pressureCoolDownMs: 60,
    pressureQuietMs: 100,
  });
  // id(6): someone views it. id(3): someone viewed it a moment ago.
  const watching = await person(base, id(6));
  const glance = await person(base, id(3));
  await until(() => glance.of("info").length > 0);
  glance.socket.close();
  await until(() => factsOf(3)?.viewers === 0);
  await until(() => watching.of("info").length > 0);
  await settle(150);
  expect(pageClosed(browser)).toEqual([]);
  const graceOf1 = factsOf(1)?.grace;
  expect(graceOf1?.kind).toBe("unviewed");
  // Pressure.
  gauge.reading = { some: 12, available: 0.5 };
  await until(() => pageClosed(browser).length === 5, 4_000);
  expect(pageClosed(browser)).toEqual([1, 2, 3, 4, 5].map((n) => `S-${id(n)}`));
  for (const n of [1, 2, 3, 4]) {
    await until(() => asleep(n));
    expect(factsOf(n)?.sleeping?.reason).toBe("pressure");
  }
  // One at a time: the cool-down lies between two sleeps.
  const times = [1, 2, 3, 4].map((n) => closedAt.get(id(n)) as number);
  for (let i = 1; i < times.length; i++)
    expect(
      (times[i] as number) - (times[i - 1] as number),
    ).toBeGreaterThanOrEqual(55);
  // id(4)'s focused field first kept it awake, then, last of all, only its
  // page could have; id(5)'s page did, and it is not asked again soon.
  await until(() => browser.called("Page.handleJavaScriptDialog").length > 0);
  await settle(300);
  expect(pageClosed(browser)).toHaveLength(5);
  expect(asleep(5)).toBe(false);
  expect(browser.targets.has(id(5))).toBe(true);
  expect(factsOf(5)?.unsaved).toBeDefined();
  // Never the viewed tab, the agent's or the thread's.
  for (const n of [6, 7, 8]) {
    expect(browser.targets.has(id(n))).toBe(true);
    expect(asleep(n)).toBe(false);
  }
  // The tab nothing held keeps F47's count in its tombstone: it ends when
  // the tab would have ended.
  expect(factsOf(1)?.grace?.kind).toBe("unviewed");
  expect(
    Math.abs(
      Date.parse(String(factsOf(1)?.grace?.endsAt)) -
        Date.parse(String(graceOf1?.endsAt)),
    ),
  ).toBeLessThanOrEqual(5);
  expect(logs).toContain(
    "memory pressure (PSI some avg10 12.0 %, MemAvailable 50 %): tabs fall asleep, one every 0.06 s at most",
  );
});

test("pressure has hysteresis: it starts at a limit, goes on between the limits, ends below both, and the rule is off with nothing to read", async () => {
  const browser = new FakeBrowser(
    [1, 2, 3, 4, 5].map((n) => tab(n, { url: `https://example.com/${n}` })),
  );
  const { gauge, read } = pressureGauge();
  const { logs } = await serve(browser, {
    holders: { launchpad: [1, 2, 3, 4, 5].map(id) },
    pressure: read,
    pressureCoolDownMs: 100,
    pressureQuietMs: 0,
  });
  const sleeping = () => [1, 2, 3, 4, 5].filter((n) => asleep(n)).length;
  // Nothing to read: off.
  gauge.reading = { some: null, available: null };
  await settle(150);
  // Between the limits, never under pressure before: nothing.
  gauge.reading = { some: 5, available: 0.12 };
  await settle(150);
  expect(pageClosed(browser)).toEqual([]);
  // At the start limit.
  gauge.reading = { some: 10, available: 0.5 };
  await until(() => sleeping() === 1);
  // Between the limits it goes on, one tab per cool-down.
  gauge.reading = { some: 5, available: 0.12 };
  await until(() => sleeping() === 2);
  // Below both stop limits it ends.
  gauge.reading = { some: 1.5, available: 0.2 };
  await settle(80);
  const settled = pageClosed(browser).length;
  await settle(300);
  expect(pageClosed(browser)).toHaveLength(settled);
  // Memory short alone is pressure too.
  gauge.reading = { some: 0, available: 0.08 };
  await until(() => sleeping() === settled + 1);
  expect(
    logs.filter((line) => line.startsWith("memory pressure (")).length,
  ).toBe(2);
  expect(logs).toContain(
    "memory pressure over (PSI some avg10 1.5 %, MemAvailable 20 %)",
  );
});

test("an agent that comes while a pressure sleep is pending keeps its tab awake: no close, then or later", async () => {
  const browser = new FakeBrowser([tab(1, { url: "https://example.com/a" })]);
  const { gauge, read } = pressureGauge();
  const { setHolds } = await serve(browser, {
    holders: { launchpad: [id(1)] },
    pressure: read,
    pressureCoolDownMs: 50,
    pressureQuietMs: 0,
  });
  // The agent binds while the page answers about unsaved input, the hub's
  // last look before the close.
  let looked = false;
  browser.onUnsavedRead = () => {
    browser.onUnsavedRead = null;
    looked = true;
    setHolds({ working: [id(1)], holders: { launchpad: [id(1)] } });
  };
  gauge.reading = { some: 40, available: 0.05 };
  await until(() => looked);
  await settle(300);
  expect(pageClosed(browser)).toEqual([]);
  expect(browser.targets.has(id(1))).toBe(true);
  expect(factsOf(1)?.agents).toEqual([`codex-${id(1).slice(-4)}`]);
  // Its daemon ends: the tab stays awake an idle time after, pressure or not.
  setHolds({ idle: [id(1)], holders: { launchpad: [id(1)] } });
  await settle(300);
  expect(pageClosed(browser)).toEqual([]);
  expect(asleep(1)).toBe(false);
});

test("a tab nothing holds keeps F47's count through the pressure rule: asleep, its tombstone ends when the tab would have; kept awake by its page, so does the tab", async () => {
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/a" }),
    tab(2, { url: "https://example.com/b" }),
  ]);
  // id(1)'s `beforeunload` objects; id(2) closes.
  browser.beforeUnload.add(id(1));
  const { gauge, read } = pressureGauge();
  await serve(browser, {
    unviewedGraceMs: 900,
    pressure: read,
    pressureCoolDownMs: 20,
    pressureQuietMs: 0,
  });
  await until(() => factsOf(1)?.grace !== null && factsOf(2)?.grace !== null);
  const endsAt = (n: number) => Date.parse(String(factsOf(n)?.grace?.endsAt));
  const before = [endsAt(1), endsAt(2)];
  gauge.reading = { some: 50, available: 0.5 };
  await until(() => asleep(2));
  await until(() => browser.called("Page.handleJavaScriptDialog").length > 0);
  await settle(30);
  expect(asleep(1)).toBe(false);
  expect(factsOf(1)?.grace?.kind).toBe("unviewed");
  expect(factsOf(2)?.grace?.kind).toBe("unviewed");
  expect(Math.abs(endsAt(1) - (before[0] as number))).toBeLessThanOrEqual(5);
  expect(Math.abs(endsAt(2) - (before[1] as number))).toBeLessThanOrEqual(5);
  // Both end at their time, the awake one as F47 ends a tab.
  await until(
    () => service?.hub.hasTab(id(1)) === false && !service?.hub.hasTab(id(2)),
    3_000,
  );
  expect(Date.now()).toBeGreaterThanOrEqual(
    Math.max(before[0] as number, before[1] as number) - 10,
  );
  expect(closedTargets(browser)).toEqual([id(1)]);
});

// ---- Remembered tabs (F57's addendum of 2026-11-03) ----------------------------

test("a link to a tab that ended opens its address again under the same id, after a restart of the browser too; an id never seen is still gone", async () => {
  let written: string | null = null;
  const remembered: HubSeams["remembered"] = {
    read: async () => written,
    write: async (text) => {
      written = text;
    },
  };
  const address = "https://example.com/report?x=1";
  const browser = new FakeBrowser([tab(1, { url: address, title: "Report" })]);
  browser.browserId = "browser-one";
  await serve(browser, { remembered });
  // The tab ends: nothing holds it, or its window closed.
  browser.targets.delete(id(1));
  browser.emit("Target.targetDestroyed", { targetId: id(1) });
  await until(() => hubNow()?.hasTab(id(1)) === false);
  await service?.stop();
  service = undefined;
  if (root) await rm(root, { recursive: true, force: true });
  // Its address was written down before the service stopped.
  expect(String(written)).toContain(address);
  // A day later the browser restarted and the view with it.
  browser.drop();
  browser.browserId = "browser-two";
  const again = await serve(browser, { remembered });
  expect(hubNow()?.hasTab(id(1))).toBe(false);
  const view = await person(again.base, id(1));
  await until(() => view.of("info").length > 0);
  expect(view.of("info")[0]).toMatchObject({
    url: address,
    title: "Report",
    loading: true,
  });
  await until(() => opened(browser, address) !== undefined);
  const reopened = opened(browser, address) as string;
  await until(() => view.of("browser").some((m) => m.state === "connected"));
  expect(view.of("closed")).toEqual([]);
  // One tab, by the id its link names.
  expect(
    hubNow()
      ?.list()
      .map((facts) => facts.id),
  ).toEqual([id(1)]);
  expect(factsOf(1)?.sleeping).toBeUndefined();
  await until(() => (again.writes.at(-1) ?? []).includes(id(1)));
  expect(again.writes.at(-1)).toContain(reopened);
  // An id the hub never saw stays gone, as before.
  const stale = await person(again.base, id(77));
  await stale.closed;
  expect(stale.of("closed")).toEqual([{ t: "closed" }]);
});

test("Probudit opens a remembered tab that ended under its id; an id never seen is not found", async () => {
  const address = "https://example.com/b";
  const browser = new FakeBrowser([tab(2, { url: address })]);
  const { base } = await serve(browser);
  browser.targets.delete(id(2));
  browser.emit("Target.targetDestroyed", { targetId: id(2) });
  await until(() => hubNow()?.hasTab(id(2)) === false);
  const woke = await loopback(base, `/.lazurio/tabs/${id(2)}/wake`, {
    method: "POST",
  });
  expect(woke).toEqual({ status: 200, body: { awake: true } });
  expect(opened(browser, address)).toBeDefined();
  expect(hubNow()?.hasTab(id(2))).toBe(true);
  const unknown = await loopback(base, `/.lazurio/tabs/${id(78)}/wake`, {
    method: "POST",
  });
  expect(unknown.status).toBe(404);
});

test("an address past the bound is never remembered, so nothing is written that a restart drops; a tab that moves to one is no longer remembered at its old address", async () => {
  let written: string | null = null;
  const remembered: HubSeams["remembered"] = {
    read: async () => written,
    write: async (text) => {
      written = text;
    },
  };
  const long = `https://example.com/?q=${"a".repeat(2_060)}`;
  const browser = new FakeBrowser([
    tab(1, { url: long }),
    tab(2, { url: "https://example.com/short" }),
  ]);
  await serve(browser, { remembered });
  // Each write waits out the hub's 2 s quiet period first; give it room.
  await until(
    () => String(written).includes("https://example.com/short"),
    5_000,
  );
  expect(String(written)).not.toContain(long);
  // Tab 2 moves to a long address: its old one is not its page any more.
  browser.emit("Target.targetInfoChanged", {
    targetInfo: { ...tab(2, { url: long }), type: "page", attached: false },
  });
  await until(
    () => !String(written).includes("https://example.com/short"),
    5_000,
  );
  for (const n of [1, 2]) {
    browser.targets.delete(id(n));
    browser.emit("Target.targetDestroyed", { targetId: id(n) });
  }
  await until(
    () =>
      hubNow()?.hasTab(id(1)) === false && hubNow()?.hasTab(id(2)) === false,
  );
  const base = `http://127.0.0.1:${service?.server.port}`;
  for (const n of [1, 2]) {
    const view = await person(base, id(n));
    await view.closed;
    expect(view.of("closed")).toEqual([{ t: "closed" }]);
  }
});

test("the 30 days count from when a tab was last seen: one that exists unchanged stays remembered, one that ended goes on the beat with no other change", async () => {
  let written: string | null = null;
  const remembered: HubSeams["remembered"] = {
    read: async () => written,
    write: async (text) => {
      written = text;
    },
  };
  const browser = new FakeBrowser([
    tab(1, { url: "https://example.com/stays" }),
    tab(2, { url: "https://example.com/ends" }),
  ]);
  const { base } = await serve(browser, {
    remembered,
    holdsEveryMs: 30,
    rememberKeepMs: 400,
    rememberRefreshMs: 100,
  });
  // The first write waits for the hub's start; a loaded macOS runner has
  // needed more than 2 s for it (#1229), while every later wait is short.
  await until(
    () => String(written).includes("https://example.com/ends"),
    10_000,
  );
  browser.targets.delete(id(2));
  browser.emit("Target.targetDestroyed", { targetId: id(2) });
  // Nothing else changes: the beat alone lets the ended tab go.
  await until(
    () => !String(written).includes("https://example.com/ends"),
    3_000,
  );
  // Well past the keep time, the unchanged tab is still remembered.
  await settle(500);
  expect(String(written)).toContain("https://example.com/stays");
  const gone = await person(base, id(2));
  await gone.closed;
  expect(gone.of("closed")).toEqual([{ t: "closed" }]);
  // It ends now, and its link opens it again.
  browser.targets.delete(id(1));
  browser.emit("Target.targetDestroyed", { targetId: id(1) });
  await until(() => hubNow()?.hasTab(id(1)) === false);
  const view = await person(base, id(1));
  await until(() => opened(browser, "https://example.com/stays") !== undefined);
  await until(() => view.of("browser").some((m) => m.state === "connected"));
  expect(view.of("closed")).toEqual([]);
}, 20_000);

// ---- Downloads to the person's computer (F39's addendum of 2026-12-01) -------

// The hub has Chrome save every download into its own folder and keeps each
// completed file in ~/Downloads (downloads.ts, against a real
// folder in environment-browser-downloads.test.ts); here the folder is a
// fake that records what the hub asked of it. The events are Chrome 156's
// (scripts/proof-browser-downloads.ts).
const incoming = "/home/x/Downloads/.incoming";
const filesLink = (name: string) =>
  `https://launchpad.example.lazurio.io/downloads/${encodeURIComponent(name)}`;

function fakeDownloads(
  answer: (
    file: string,
    name: string,
    own: boolean,
  ) => Awaited<ReturnType<NonNullable<HubSeams["downloads"]>["keep"]>> = (
    _file,
    name,
  ) => ({ name, size: 13, url: filesLink(name) }),
  folder: string | null = incoming,
) {
  const kept: [string, string, boolean][] = [];
  /** What the hub's folder holds, as Chrome names the files. */
  const files: { completed: string[]; running: string[] } = {
    completed: [],
    running: [],
  };
  return {
    kept,
    files,
    seams: {
      sweep: async () => ({
        completed: [...files.completed],
        running: [...files.running],
      }),
      incoming: async () => folder,
      keep: async (file: string, name: string, own: boolean) => {
        kept.push([file, name, own]);
        // The hub's own file is moved out of its folder.
        if (own)
          files.completed = files.completed.filter(
            (guid) => `${incoming}/${guid}` !== file,
          );
        return answer(file, name, own);
      },
    },
  };
}

/** A download of a tab as Chrome reports it: the tab's session and the
 * browser's name it when it begins, the browser's says where the file is
 * when it completes. */
function download(
  browser: FakeBrowser,
  target: string | null,
  guid: string,
  name: string,
) {
  const begin = {
    frameId: "F",
    guid,
    url: "https://example.com/file",
    suggestedFilename: name,
  };
  if (target !== null)
    browser.emit("Page.downloadWillBegin", begin, `S-${target}`);
  browser.emit("Browser.downloadWillBegin", begin);
  return {
    completed: (filePath: string | undefined = `${incoming}/${guid}`) => {
      if (target !== null)
        browser.emit(
          "Page.downloadProgress",
          { guid, totalBytes: 13, receivedBytes: 13, state: "completed" },
          `S-${target}`,
        );
      browser.emit("Browser.downloadProgress", {
        guid,
        totalBytes: 13,
        receivedBytes: 13,
        state: "completed",
        ...(filePath === undefined ? {} : { filePath }),
      });
    },
    canceled: () =>
      browser.emit("Browser.downloadProgress", {
        guid,
        totalBytes: 100_000,
        receivedBytes: 0,
        state: "canceled",
      }),
  };
}

const behavior = {
  method: "Browser.setDownloadBehavior",
  params: {
    behavior: "allowAndName",
    downloadPath: incoming,
    eventsEnabled: true,
  },
};

test("the hub has Chrome save downloads into its folder and offers a completed file to the tab's viewers", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const folder = fakeDownloads();
  const { base } = await serve(browser, { downloads: folder.seams });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  expect(browser.called("Browser.setDownloadBehavior")).toEqual([behavior]);
  const view = await person(base, id(1));
  download(browser, id(1), "g1", "faktura.pdf").completed();
  await until(() => view.of("downloaded").length > 0);
  await settle();
  // Offered once, though Chrome says it twice (the tab's and the browser's
  // session); moved from the hub's folder under the page's name.
  expect(view.of("downloaded")).toEqual([
    {
      t: "downloaded",
      name: "faktura.pdf",
      size: 13,
      url: filesLink("faktura.pdf"),
    },
  ]);
  expect(folder.kept).toEqual([[`${incoming}/g1`, "faktura.pdf", true]]);
  // The hub's own folder: nothing to set again.
  expect(browser.called("Browser.setDownloadBehavior")).toHaveLength(1);
  // Without the path in the event (an older Chrome) the file lies in the
  // hub's folder under its GUID.
  download(browser, id(1), "g2", "faktura.pdf").completed(undefined);
  await until(() => folder.kept.length > 1);
  expect(folder.kept[1]).toEqual([`${incoming}/g2`, "faktura.pdf", true]);
});

test("a file that landed in another client's folder is copied, offered, and the hub's folder is set again", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const folder = fakeDownloads();
  const { base, logs } = await serve(browser, { downloads: folder.seams });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const view = await person(base, id(1));
  download(browser, id(1), "g3", "export.csv").completed(
    "/home/x/Documents/ukol/5ebc5574",
  );
  await until(() => view.of("downloaded").length > 0);
  expect(folder.kept).toEqual([
    ["/home/x/Documents/ukol/5ebc5574", "export.csv", false],
  ]);
  await until(() => browser.called("Browser.setDownloadBehavior").length > 1);
  expect(browser.called("Browser.setDownloadBehavior")).toEqual([
    behavior,
    behavior,
  ]);
  expect(logs.some((line) => line.includes("landed outside"))).toBe(true);
  // Chrome's own ~/Downloads after such a client went away: the same.
  download(browser, id(1), "g4", "a.pdf").completed("/home/x/Downloads/a.pdf");
  await until(() => view.of("downloaded").length > 1);
  expect(folder.kept[1]).toEqual(["/home/x/Downloads/a.pdf", "a.pdf", false]);
});

test("a download nobody views is kept and offered to nobody, a later viewer gets nothing, a cancelled one is told", async () => {
  const browser = new FakeBrowser([tab(1), tab(2)]);
  const folder = fakeDownloads();
  const { base } = await serve(browser, { downloads: folder.seams });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const first = await person(base, id(1));
  // An agent's window nobody views: the file is kept all the same.
  download(browser, id(2), "g5", "report.pdf").completed();
  await until(() => folder.kept.length > 0);
  await settle();
  expect(folder.kept).toEqual([[`${incoming}/g5`, "report.pdf", true]]);
  expect(first.of("downloaded")).toEqual([]);
  // Someone views that tab only after it completed: no offer.
  const late = await person(base, id(2));
  await settle(50);
  expect(late.of("downloaded")).toEqual([]);
  // Only the browser's session named it (a frame the hub has no session
  // of): kept, offered to nobody.
  download(browser, null, "g6", "frame.pdf").completed();
  await until(() => folder.kept.length > 1);
  await settle();
  expect(first.of("downloaded")).toEqual([]);
  // The server broke it off: the viewers are told, with a servable name.
  download(browser, id(1), "g7", ".tajne.zip").canceled();
  await until(() => first.of("download-failed").length > 0);
  expect(first.of("download-failed")).toEqual([
    { t: "download-failed", name: "tajne.zip" },
  ]);
  expect(folder.kept).toHaveLength(2);
});

test("a file that could not be kept, or that no Files page serves, is offered to nobody", async () => {
  const browser = new FakeBrowser([tab(1)]);
  let answer: Awaited<ReturnType<NonNullable<HubSeams["downloads"]>["keep"]>> =
    null;
  const folder = fakeDownloads(() => answer);
  const { base } = await serve(browser, { downloads: folder.seams });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const view = await person(base, id(1));
  // Gone meanwhile: the agent that chose its place renamed it.
  download(browser, id(1), "g8", "a.pdf").completed("/agent/g8");
  await until(() => folder.kept.length > 0);
  answer = { name: "b.pdf", size: 1, url: null };
  download(browser, id(1), "g9", "b.pdf").completed();
  await until(() => folder.kept.length > 1);
  await settle(50);
  expect(view.of("downloaded")).toEqual([]);
  expect(view.of("download-failed")).toEqual([]);
});

test("without a usable folder, or without the seam, the hub leaves the browser's downloads alone", async () => {
  for (const downloads of [fakeDownloads(undefined, null).seams, undefined]) {
    const browser = new FakeBrowser([tab(1)]);
    const { base } = await serve(
      browser,
      downloads === undefined ? {} : { downloads },
    );
    const view = await person(base, id(1));
    download(browser, id(1), "g10", "a.pdf").completed(
      "/home/x/Downloads/a.pdf",
    );
    await settle(50);
    expect(browser.called("Browser.setDownloadBehavior")).toEqual([]);
    expect(view.of("downloaded")).toEqual([]);
    view.socket.close();
    await service?.stop();
    service = undefined;
  }
});

test("after a reconnect to the browser the hub sets its folder again", async () => {
  const browser = new FakeBrowser([tab(1)]);
  await serve(browser, { downloads: fakeDownloads().seams });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  browser.drop();
  await until(() => browser.connections > 1);
  await until(() => browser.called("Browser.setDownloadBehavior").length > 1);
  expect(browser.called("Browser.setDownloadBehavior")).toEqual([
    behavior,
    behavior,
  ]);
});

// Pablo's review of #1367: the offer goes to those who view the tab when the
// download ends, however long keeping the file takes.
test("a slow keep offers the file to the viewers at its end who still view the tab, never to one who came later", async () => {
  const browser = new FakeBrowser([tab(1)]);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const folder = fakeDownloads();
  const slow = {
    ...folder.seams,
    keep: async (file: string, name: string, own: boolean) => {
      const kept = await folder.seams.keep(file, name, own);
      await gate;
      return kept;
    },
  };
  const { base } = await serve(browser, { downloads: slow });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const stays = await person(base, id(1));
  const leaves = await person(base, id(1));
  download(browser, id(1), "g11", "velky.zip").completed();
  await until(() => folder.kept.length > 0);
  // While the file is being kept, one viewer goes and another comes.
  leaves.socket.close();
  await leaves.closed;
  const late = await person(base, id(1));
  await settle(50);
  release();
  await until(() => stays.of("downloaded").length > 0);
  await settle(50);
  expect(stays.of("downloaded")).toEqual([
    {
      t: "downloaded",
      name: "velky.zip",
      size: 13,
      url: filesLink("velky.zip"),
    },
  ]);
  expect(late.of("downloaded")).toEqual([]);
  expect(leaves.of("downloaded")).toEqual([]);
});

test("many downloads at once each keep their name and their offer", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const folder = fakeDownloads();
  const { base } = await serve(browser, { downloads: folder.seams });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const view = await person(base, id(1));
  const count = 70;
  const all = Array.from({ length: count }, (_, n) =>
    download(browser, id(1), `m${n}`, `soubor-${n}.pdf`),
  );
  // The first one begun ends last.
  for (const one of [...all.slice(1), all[0]]) one?.completed();
  await until(() => view.of("downloaded").length === count);
  expect(folder.kept.map(([, name]) => name).sort()).toEqual(
    Array.from({ length: count }, (_, n) => `soubor-${n}.pdf`).sort(),
  );
  expect(view.of("downloaded").at(-1)?.name).toBe("soubor-0.pdf");
});

// Pablo's review of #1367: Chrome tells a download's end only to the
// connection that saw it begin, and replays nothing to a new one (measured on
// Chrome 156: the file goes from <guid>.crdownload to <guid> in the hub's
// folder all the same).
test("a download that ends while the hub is away is kept at the reconnect and offered to nobody; one still written is kept when it ends", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const folder = fakeDownloads();
  const { base, logs } = await serve(browser, {
    downloads: folder.seams,
    downloadSweepMs: 20,
  });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const view = await person(base, id(1));
  const guids = {
    ended: "0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e01",
    running: "0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e02",
    cancelled: "0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e03",
  };
  download(browser, id(1), guids.ended, "skoncil.pdf");
  download(browser, id(1), guids.running, "bezi.zip");
  download(browser, id(1), guids.cancelled, "zrusen.pdf");
  // The hub is away; meanwhile one ends, one goes on, one is cancelled.
  browser.drop();
  folder.files.completed = [guids.ended];
  folder.files.running = [guids.running];
  await until(() => browser.connections > 1);
  await until(() => folder.kept.length > 0);
  expect(folder.kept).toEqual([
    [`${incoming}/${guids.ended}`, "skoncil.pdf", true],
  ]);
  expect(
    logs.some((line) => line.includes("while the hub was not connected")),
  ).toBe(true);
  // The one still written ends later, with no event: the hub looks again.
  folder.files.completed = [guids.running];
  folder.files.running = [];
  await until(() => folder.kept.length > 1);
  expect(folder.kept[1]).toEqual([
    `${incoming}/${guids.running}`,
    "bezi.zip",
    true,
  ]);
  await settle(60);
  expect(folder.kept).toHaveLength(2);
  // Who viewed the tab when they ended is not known: no offer.
  expect(view.of("downloaded")).toEqual([]);
  // The cancelled one was forgotten: should its GUID ever turn up, it has
  // no name any more.
  folder.files.completed = [guids.cancelled];
  browser.drop();
  await until(() => folder.kept.length > 2);
  expect(folder.kept[2]).toEqual([
    `${incoming}/${guids.cancelled}`,
    "download",
    true,
  ]);
});

test("a reconnect during a sweep that is still keeping a file gets a sweep of its own", async () => {
  const browser = new FakeBrowser([tab(1)]);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let gated = true;
  const folder = fakeDownloads();
  const slow = {
    ...folder.seams,
    keep: async (file: string, name: string, own: boolean) => {
      const kept = await folder.seams.keep(file, name, own);
      if (gated) await gate;
      return kept;
    },
  };
  await serve(browser, { downloads: slow, downloadSweepMs: 20 });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const first = "1b8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e01";
  const second = "1b8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e02";
  download(browser, id(1), first, "prvni.pdf");
  browser.drop();
  folder.files.completed = [first];
  await until(() => browser.connections > 1);
  // The first sweep keeps the first file, slowly; meanwhile a second
  // download begins, the hub is away again, and the download ends.
  await until(() => folder.kept.length > 0);
  await until(() => browser.called("Browser.setDownloadBehavior").length > 1);
  download(browser, id(1), second, "druhy.pdf");
  browser.drop();
  folder.files.completed = [second];
  await until(() => browser.connections > 2);
  await until(() => browser.called("Browser.setDownloadBehavior").length > 2);
  gated = false;
  release();
  await until(() => folder.kept.length > 1);
  expect(folder.kept).toEqual([
    [`${incoming}/${first}`, "prvni.pdf", true],
    [`${incoming}/${second}`, "druhy.pdf", true],
  ]);
});

// The limit F39's addendum names: Chrome says where a download into another
// client's folder lies only in the event of its end; when the hub misses
// that event, nothing can find the file.
test("a download into another client's folder that ends while the hub is away is left where it is", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const folder = fakeDownloads();
  const { base } = await serve(browser, {
    downloads: folder.seams,
    downloadSweepMs: 20,
  });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const view = await person(base, id(1));
  download(browser, id(1), "2c8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e01", "jinde.pdf");
  // It ends in the agent's folder while the hub is away; the hub's own
  // folder holds nothing of it.
  browser.drop();
  await until(() => browser.connections > 1);
  // The hub's folder is set again at the reconnect, as at every connection.
  await until(() => browser.called("Browser.setDownloadBehavior").length > 1);
  await settle(80);
  expect(folder.kept).toEqual([]);
  expect(view.of("downloaded")).toEqual([]);
});

test("a download into another client's folder still written at the reconnect is never found, and its end is never heard", async () => {
  const browser = new FakeBrowser([tab(1)]);
  const folder = fakeDownloads();
  const { base } = await serve(browser, {
    downloads: folder.seams,
    downloadSweepMs: 20,
  });
  await until(() => browser.called("Browser.setDownloadBehavior").length > 0);
  const view = await person(base, id(1));
  download(
    browser,
    id(1),
    "3c8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e01",
    "bezi-jinde.zip",
  );
  // Still written in the agent's folder when the hub comes back: its own
  // folder holds nothing of it, so the sweep neither keeps nor waits for it.
  browser.drop();
  await until(() => browser.connections > 1);
  await until(() => browser.called("Browser.setDownloadBehavior").length > 1);
  // It ends later; Chrome tells the end only to the connection it began on.
  await settle(120);
  expect(folder.kept).toEqual([]);
  expect(view.of("downloaded")).toEqual([]);
});

test("the files of the hub's folder: a GUID is a completed download, with .crdownload one still written, anything else none", () => {
  expect(
    incomingFiles([
      "0A8F2C1E-1B2C-4D3E-8F40-5A6B7C8D9E01",
      "0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e02.crdownload",
      "faktura.pdf",
      "0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e0.crdownload",
      "x0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e04",
      ".lazurio-upload-ab.part",
    ]),
  ).toEqual({
    completed: ["0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e01"],
    running: ["0a8f2c1e-1b2c-4d3e-8f40-5a6b7c8d9e02"],
  });
});
