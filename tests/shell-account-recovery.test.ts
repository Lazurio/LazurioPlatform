import { expect, test } from "bun:test";
import { readAccount } from "../src/launchpad/account";
import {
  type AccountReadFailure,
  accountCacheKey,
  readAccountJson,
  rememberAccount,
} from "../src/shell/account";
import { parseShell, parseShellAccount } from "../src/shell/contract";
import { watchPageReturn } from "../src/shell/document-read";
import { createShellState } from "../src/shell/state";
import { accountDocument } from "./fixtures/account-document";
import { spyStore } from "./fixtures/shell-state";

const quiet = () => {};
const answer = (status: number) =>
  new Response(JSON.stringify(accountDocument()), { status });
const local = parseShell({
  schema: "lazurio.shell.v1",
  locale: "en",
  current: "local.example",
  operator: { initials: "A", login: "ada", avatar: null },
  environments: [
    {
      id: "local.example",
      label: "Local",
      kind: "work",
      organizations: ["example"],
      assignee: "ada",
      apps: {
        apps: "https://launchpad.local.example.lazurio.io/",
        chat: null,
        automate: null,
      },
    },
  ],
  organizations: [
    {
      slug: "example",
      name: "Example",
      avatar: null,
      dashboard: "https://dashboard.lazurio.ai/orgs/example",
    },
  ],
  dashboard: "https://dashboard.lazurio.ai/",
  account: "https://dashboard.lazurio.ai/settings",
  addOrganization: "https://dashboard.lazurio.ai/add-organization",
});

test("a first account read recovers for both the rail and Apps without reloading", async () => {
  let calls = 0;
  const shared = readAccountJson(
    async () => answer(++calls === 1 ? 503 : 200),
    100,
    quiet,
    null,
    [0],
  );
  const state = createShellState({
    source: () => "origin",
    read: () => shared,
    report: quiet,
    store: null,
  });
  expect(local).not.toBeNull();
  if (local === null) throw new Error("Invalid local fixture");
  state.provideShell(local);
  state.requestAccount();
  state.requestAccount();
  expect(state.drawn()?.environments).toHaveLength(1);
  const apps = await readAccount(() => shared);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(apps).not.toBeNull();
  expect(state.drawn()?.environments.length).toBeGreaterThan(1);
  expect(calls).toBe(2);
});

test("a timed out request is aborted and a later attempt recovers", async () => {
  let calls = 0;
  let aborted = false;
  const read = await readAccountJson(
    (_path, init) => {
      if (++calls > 1) return Promise.resolve(answer(200));
      return new Promise((_resolve, reject) =>
        init.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("aborted", "AbortError"));
        }),
      );
    },
    10,
    quiet,
    null,
    [0],
  );
  expect(aborted).toBe(true);
  expect(parseShellAccount(read)).not.toBeNull();
  expect(calls).toBe(2);
});

test("temporary network and server failures recover, but the retry budget is finite", async () => {
  for (const status of [408, 500, 502, 503, 504]) {
    let calls = 0;
    expect(
      await readAccountJson(
        async () => answer(++calls < 3 ? status : 200),
        100,
        quiet,
        null,
        [0, 0],
      ),
    ).not.toBeNull();
    expect(calls).toBe(3);
  }
  let calls = 0;
  const lines: string[] = [];
  expect(
    await readAccountJson(
      async () => {
        calls++;
        throw new TypeError("network unavailable");
      },
      100,
      (line) => lines.push(line),
      null,
      [0, 0],
    ),
  ).toBeNull();
  expect(calls).toBe(3);
  expect(lines).toHaveLength(1);
});

test("a refusal stops recovery immediately and clears the remembered account", async () => {
  for (const status of [401, 403, 404]) {
    const store = spyStore();
    const account = parseShellAccount(accountDocument());
    if (account === null) throw new Error("Invalid account fixture");
    rememberAccount(account, account.operator.login, store);
    expect(store.values.has(accountCacheKey)).toBe(true);
    let calls = 0;
    expect(
      await readAccountJson(
        async () => answer(++calls === 1 ? 503 : status),
        100,
        quiet,
        store,
        [0, 0],
      ),
    ).toBeNull();
    expect(calls).toBe(2);
    expect(store.values.has(accountCacheKey)).toBe(false);
  }
});

test("other client errors and malformed success are terminal", async () => {
  for (const response of [
    answer(400),
    answer(429),
    new Response("<html>sign in</html>"),
  ]) {
    let calls = 0;
    expect(
      await readAccountJson(
        async () => {
          calls++;
          return response;
        },
        100,
        quiet,
        null,
        [0, 0],
      ),
    ).toBeNull();
    expect(calls).toBe(1);
  }
});

// Use production retry delays here: changing them to an unbounded or longer
// retry sequence must not silently widen the page's request budget.
test("the production policy stops after three transient failures", async () => {
  let calls = 0;
  expect(
    await readAccountJson(
      async () => {
        calls++;
        return answer(503);
      },
      100,
      quiet,
      null,
    ),
  ).toBeNull();
  expect(calls).toBe(3);
});

test("a read cycle says whether it ended for a transient or a final cause", async () => {
  const ended = async (status: number | "throw" | "not json") => {
    let failure = null as AccountReadFailure | null;
    await readAccountJson(
      async () => {
        if (status === "throw") throw new TypeError("offline");
        if (status === "not json")
          return new Response("<html>", { status: 200 });
        return answer(status);
      },
      100,
      quiet,
      null,
      [0],
      { refused: () => false },
      null,
      undefined,
      (kind) => {
        failure = kind;
      },
    );
    return failure;
  };
  expect(await ended(503)).toBe("transient");
  expect(await ended("throw")).toBe("transient");
  expect(await ended(403)).toBe("final");
  expect(await ended(404)).toBe("final");
  expect(await ended("not json")).toBe("final");
  expect(await ended(200)).toBeNull();
});

test("a 403 environment_unknown ends a cycle for a later read, every other refusal stays final", async () => {
  // F37's addendum of 2026-12-13: the Dashboard answers an Environment it has
  // no card for yet with 403 {"error":"environment_unknown"}; a release adds the
  // card while the page stays open, so the page reads again when shown.
  const refused = async (body: string, status = 403) => {
    let failure = null as AccountReadFailure | null;
    let calls = 0;
    const store = spyStore();
    store.setItem(accountCacheKey, "{}");
    await readAccountJson(
      async () => {
        calls++;
        return new Response(body, { status });
      },
      100,
      quiet,
      store,
      [0, 0],
      { refused: () => false },
      null,
      undefined,
      (kind) => {
        failure = kind;
      },
    );
    return { failure, calls, kept: store.getItem(accountCacheKey) };
  };
  const unknown = await refused(
    JSON.stringify({ error: "environment_unknown" }),
  );
  // Once per cycle: the answer would not change within it.
  expect(unknown).toEqual({ failure: "transient", calls: 1, kept: null });
  expect(
    (await refused(JSON.stringify({ error: "not_assigned" }))).failure,
  ).toBe("final");
  expect((await refused("environment_unknown")).failure).toBe("final");
  expect(
    (
      await refused(
        JSON.stringify({
          error: "environment_unknown",
          pad: "x".repeat(2_000),
        }),
      )
    ).failure,
  ).toBe("final");
  expect(
    (await refused(JSON.stringify({ error: "environment_unknown" }), 404))
      .failure,
  ).toBe("final");
  expect(
    (await refused(JSON.stringify({ error: "environment_unknown" }), 401))
      .failure,
  ).toBe("final");
});

test("online in a hidden tab leaves the retry available as soon as the rail is visible", async () => {
  if (local === null) throw new Error("Invalid local fixture");
  const document = Object.assign(new EventTarget(), { hidden: false });
  const window = new EventTarget();
  let reads = 0;
  const state = createShellState({
    source: () => "origin",
    read: async () => (++reads === 1 ? null : accountDocument()),
    retry: () => true,
    report: quiet,
    store: null,
    log: quiet,
  });
  state.provideShell(local);
  state.requestAccount();
  await Bun.sleep(0);
  expect(reads).toBe(1);

  watchPageReturn(document, window, state.retryAccount);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  expect(reads).toBe(1);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  expect(reads).toBe(2);
  await Bun.sleep(0);
  expect(state.drawn()?.environments.length).toBeGreaterThan(1);
});

test("a page shown again reads the account once more after a transient failure, never after an account or a refusal", async () => {
  if (local === null) throw new Error("Invalid local fixture");
  const answers: unknown[] = [null, accountDocument()];
  let reads = 0;
  let retryable = true;
  let retries = 0;
  const state = createShellState({
    source: () => "origin",
    read: async () => answers[reads++] ?? null,
    retry: () => {
      retries += 1;
      return retryable;
    },
    report: quiet,
    store: null,
    log: quiet,
  });
  state.provideShell(local);
  // Before the account is asked for, a shown page reads nothing.
  state.retryAccount();
  expect(reads).toBe(0);
  state.requestAccount();
  // While the first read runs, nothing more is read.
  state.retryAccount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reads).toBe(1);
  expect(state.drawn()?.environments).toHaveLength(1);

  state.retryAccount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reads).toBe(2);
  expect(state.drawn()?.environments.length).toBeGreaterThan(1);
  expect(state.viewer()).not.toBeNull();

  // With an account, being shown again reads nothing more.
  state.retryAccount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reads).toBe(2);
  expect(retries).toBe(1);

  // A final failure (the retry declines) stays final.
  const final = createShellState({
    source: () => "origin",
    read: async () => {
      reads += 1;
      return null;
    },
    retry: () => {
      retryable = false;
      return retryable;
    },
    report: quiet,
    store: null,
    log: quiet,
  });
  reads = 0;
  final.provideShell(local);
  final.requestAccount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  final.retryAccount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reads).toBe(1);
  expect(final.drawn()?.environments).toHaveLength(1);
});

test("after a 403 environment_unknown the page reads once, nothing while hidden, and once more when shown", async () => {
  if (local === null) throw new Error("Invalid local fixture");
  // The page's read as elements.ts wires it (pageAccountJson and
  // retryPageAccount), with this test's fetch: one cycle, allowed again only
  // after a transient end.
  let calls = 0;
  const fetcher = async () =>
    ++calls === 1
      ? new Response(JSON.stringify({ error: "environment_unknown" }), {
          status: 403,
        })
      : answer(200);
  let pending: Promise<unknown> | null = null;
  let later = false;
  const read = () => {
    if (pending === null)
      pending = readAccountJson(
        fetcher,
        100,
        quiet,
        null,
        [0, 0],
        { refused: () => false },
        null,
        undefined,
        (kind) => {
          later = kind === "transient";
        },
      );
    return pending;
  };
  const retry = () => {
    if (!later) return false;
    later = false;
    pending = null;
    return true;
  };
  const state = createShellState({
    source: () => "origin",
    read,
    retry,
    report: quiet,
    store: null,
    log: quiet,
  });
  state.provideShell(local);
  state.requestAccount();
  await Bun.sleep(0);
  await pending;
  await Bun.sleep(0);
  // One request for the refusal, no retry within the cycle.
  expect(calls).toBe(1);
  expect(state.drawn()?.environments.length).toBe(1);

  const document = Object.assign(new EventTarget(), { hidden: true });
  const window = new EventTarget();
  watchPageReturn(document, window, state.retryAccount);
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("focus"));
  // Nothing while the tab is hidden.
  expect(calls).toBe(1);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await pending;
  await Bun.sleep(0);
  // Shown again: one new read, and the answer draws the full list.
  expect(calls).toBe(2);
  expect(state.drawn()?.environments.length).toBeGreaterThan(1);
});

test("a 403 whose body cannot be read still forgets the remembered account and stays final", async () => {
  let failure = null as AccountReadFailure | null;
  const store = spyStore();
  store.setItem(accountCacheKey, "{}");
  const broken = new ReadableStream({
    start(controller) {
      controller.error(new Error("connection reset"));
    },
  });
  await readAccountJson(
    async () => new Response(broken, { status: 403 }),
    100,
    quiet,
    store,
    [0],
    { refused: () => false },
    null,
    undefined,
    (kind) => {
      failure = kind;
    },
  );
  expect(failure).toBe("final");
  expect(store.getItem(accountCacheKey)).toBeNull();
});

test("a 403 body that keeps arriving past the limit ends the read at once and stays final", async () => {
  // Two 600-byte chunks pass the 1 024-byte limit, and the body never ends
  // by itself: the read must stop at the limit, not wait for the end.
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(600).fill(0x20));
      controller.enqueue(new Uint8Array(600).fill(0x20));
    },
    cancel() {
      cancelled = true;
    },
  });
  let failure = null as AccountReadFailure | null;
  const store = spyStore();
  store.setItem(accountCacheKey, "{}");
  const started = Date.now();
  await readAccountJson(
    async () => new Response(endless, { status: 403 }),
    5_000,
    quiet,
    store,
    [0],
    { refused: () => false },
    null,
    undefined,
    (kind) => {
      failure = kind;
    },
  );
  expect(Date.now() - started).toBeLessThan(1_000);
  expect(failure).toBe("final");
  expect(cancelled).toBe(true);
  expect(store.getItem(accountCacheKey)).toBeNull();
});

test("the latest return decides the frame even across a late first read, failure and sign-in", async () => {
  if (local === null) throw new Error("Invalid local fixture");
  const owner = { subject: "https://auth.example/realms/example/1" };
  const guest = { subject: "https://auth.example/realms/example/2" };
  const first = Promise.withResolvers<unknown>();
  const older = Promise.withResolvers<unknown>();
  const state = createShellState({
    source: () => "origin",
    read: () => first.promise,
    report: quiet,
    store: null,
  });
  state.provideShell(local);
  state.requestAccount();
  const slow = state.refreshFrame(() => older.promise);
  const viewer = () => state.frame().viewer?.identity;
  expect(viewer()).toBeUndefined();
  await state.refreshFrame(async (language) => {
    expect(language).toBe("en");
    return accountDocument({ identity: guest });
  });
  expect(viewer()).toEqual(guest);
  older.resolve(accountDocument({ identity: owner }));
  await slow;
  first.resolve(accountDocument({ identity: owner }));
  await Bun.sleep(0);
  expect(viewer()).toEqual(guest);

  const pending = Promise.withResolvers<unknown>();
  const refused = state.refreshFrame(() => pending.promise);
  expect(viewer()).toBeUndefined();
  pending.resolve(null);
  await refused;
  expect(viewer()).toBeUndefined();
  await state.refreshFrame(async () => accountDocument({ identity: owner }));
  expect(viewer()).toEqual(owner);
  await state.refreshFrame(async () => accountDocument());
  expect(viewer()).toBeUndefined();
});
