import { describe, expect, test } from "bun:test";
import type { ApplicationCard } from "@lazurio/platform/integrations/applications";
import type {
  CustomServer,
  IntegrationAccount,
  IntegrationApp,
  IntegrationsOverview,
} from "@lazurio/platform/integrations/model";
import { appTools } from "@lazurio/platform/integrations/path";
import { toolCatalog } from "@lazurio/platform/tools/catalog";
import {
  byAgent,
  connectionsList,
  connectionsPlace,
  type Entry,
  entryOf,
  type Field,
  fields,
  found,
  missing,
  outdated,
  placeOf,
  readApplications,
  saysItself,
  troubles,
} from "./connectionsView";
import { stepHref } from "./step/stepView";

const app = (
  id: string,
  extra: Partial<IntegrationApp> = {},
): IntegrationApp => ({
  id,
  name: id,
  path: { path: "direct" },
  connected: false,
  accounts: [],
  catalog: true,
  link: null,
  ...extra,
});
const account = (
  extra: Partial<IntegrationAccount> = {},
): IntegrationAccount => ({
  path: "direct",
  selector: "org/notion-com/default",
  label: "jana@example.com",
  state: "connected",
  spare: false,
  manage: null,
  ...extra,
});
const server = (id: string, extra: Partial<CustomServer>): CustomServer => ({
  id,
  name: id,
  kind: "remote",
  target: `https://${id}.example.com/mcp`,
  state: "connected",
  tools: 3,
  lasting: true,
  ...extra,
});
const overview = (
  extra: Partial<IntegrationsOverview> = {},
): IntegrationsOverview => ({
  kind: "integrations",
  locale: "en",
  scope: "organization",
  page: null,
  composio: {
    allowed: true,
    source: "environment",
    ready: true,
    disconnect: true,
    update: false,
    apps: null,
    organization: { name: "Example", state: "matches" },
  },
  sources: { tools: "ok", executor: "ok", composio: "ok" },
  tools: [],
  apps: [],
  custom: [],
  readAt: "2026-12-26T00:00:00.000Z",
  ...extra,
});
const application = (
  state: ApplicationCard["state"],
  ...accounts: ApplicationCard["accounts"][number]["state"][]
): ApplicationCard => ({
  id: "a".repeat(64),
  name: "Orders",
  module: "orders",
  state,
  accounts: accounts.map((account, index) => ({
    id: String(index).repeat(64),
    name: `person-${index}`,
    state: account,
  })),
});
const names = Object.fromEntries(
  fields.map((field) => [field, field === "mail" ? "Pošta a kalendář" : field]),
) as Record<Field, string>;
const ids = (entries: readonly Entry[]) => entries.map(({ id }) => id);

describe("the Integrations screen", () => {
  test("a place names the list or one app, and nothing else", () => {
    expect(connectionsPlace("")).toEqual({ kind: "list" });
    expect(connectionsPlace(placeOf("notion"))).toEqual({
      kind: "app",
      id: "notion",
    });
    for (const wrong of ["app", "app/", "app/a/b", "custom", "/app/a"])
      expect(connectionsPlace(wrong)).toBeNull();
  });

  test("what could not be verified is never offered to connect nor counted as connected", () => {
    const list = connectionsList(
      overview({
        apps: [
          app("notion", { connected: null, unknown: "executor-unavailable" }),
          app("gmail", {
            connected: null,
            unknown: "composio-unverified",
            path: { path: "composio", signIn: false },
            accounts: [account({ path: "composio" })],
          }),
        ],
      }),
      null,
      "en",
    );
    expect(ids(list.unverified)).toEqual(["notion"]);
    expect(list.more).toEqual([]);
    // Its account is known, so it stays among the person's own.
    expect(ids(list.mine)).toContain("gmail");
    expect(list.mine.find(({ id }) => id === "gmail")?.standing).toBe(
      "unknown",
    );
  });

  test("what waits for the person comes before what works", () => {
    const list = connectionsList(
      overview({
        apps: [
          app("notion", { connected: true, accounts: [account()] }),
          app("zoom", { accounts: [account({ state: "expired" })] }),
        ],
        custom: [
          server("works", {}),
          server("broken", { state: "failed" }),
          server("ends", { state: "expired" }),
          server("unfinished", { state: "unconnected", lasting: null }),
          server("command", {
            kind: "command",
            state: "expired",
            lasting: null,
          }),
        ],
      }),
      null,
      "en",
    );
    expect(ids(list.mine)).toEqual([
      "zoom",
      "broken",
      "ends",
      "unfinished",
      "command",
      "composio",
      "notion",
      "works",
    ]);
    const reconnects = list.mine.flatMap((entry) =>
      entry.kind === "server" && entry.reconnect ? [entry.id] : [],
    );
    expect(reconnects).toEqual(["ends", "unfinished"]);
  });

  test("a spare account alone does not make an app connected", () => {
    const list = connectionsList(
      overview({
        apps: [app("notion", { accounts: [account({ spare: true })] })],
      }),
      null,
      "en",
    );
    expect(list.more.flatMap(({ entries }) => ids(entries))).toEqual([
      "notion",
    ]);
  });

  test("an account leads to where it can really be disconnected", () => {
    const manage = "https://dashboard.composio.dev/example";
    const leave = (disconnect: boolean, of: Partial<IntegrationAccount>) => {
      const base = overview();
      const list = connectionsList(
        {
          ...base,
          composio: { ...base.composio, disconnect },
          apps: [app("zoom", { connected: true, accounts: [account(of)] })],
        },
        null,
        "en",
      );
      return entryOf(list, "zoom")?.accounts[0]?.leave;
    };
    const step = (path: "direct" | "composio") => ({
      kind: "disconnect",
      href: stepHref({
        kind: "leave",
        app: "zoom",
        path,
        account: account().selector as string,
      }),
    });
    expect(leave(false, {})).toEqual(step("direct") as never);
    expect(leave(true, { path: "composio", manage })).toEqual(
      step("composio") as never,
    );
    expect(leave(false, { path: "composio", manage })).toEqual({
      kind: "manage",
      href: manage,
    });
    expect(leave(true, { selector: null })).toBeNull();
  });

  test("Composio stands before the apps only until it is connected", () => {
    const base = overview();
    const at = (
      composio: Partial<IntegrationsOverview["composio"]>,
      source: IntegrationsOverview["sources"]["composio"],
    ) => {
      const list = connectionsList(
        {
          ...base,
          composio: { ...base.composio, ...composio },
          sources: { ...base.sources, composio: source },
        },
        null,
        "en",
      );
      return [list.composio?.state ?? null, ids(list.mine)];
    };
    expect(at({}, "ok")).toEqual([null, ["composio"]]);
    expect(at({ ready: false }, "signed-out")).toEqual(["signed-out", []]);
    // A sign-in Composio refuses waits for the person among their own.
    expect(
      at(
        { ready: false, signIn: { state: "lapsed", renew: null } },
        "signed-out",
      ),
    ).toEqual([null, ["composio"]]);
    expect(at({ allowed: false }, "not-allowed")).toEqual(["not-allowed", []]);
    // Not readable is neither connected nor to be connected.
    expect(at({}, "unreadable")).toEqual([null, []]);
  });

  test("the Organization's Applications are a field of their own, until they are read missing", () => {
    const card: ApplicationCard = {
      id: "application:orders",
      name: "Orders",
      module: "orders",
      state: "off",
      accounts: [],
    };
    const more = (cards: readonly ApplicationCard[] | null) =>
      connectionsList(overview(), cards, "en").more.map(({ field }) => field);
    expect(more([card])).toEqual(["applications"]);
    expect(more(null)).toEqual([]);
    expect(
      ids(
        connectionsList(overview(), [{ ...card, state: "unknown" }], "en")
          .unverified,
      ),
    ).toEqual([card.id]);
  });

  test("the search ignores case and diacritics, finds by field and account, the person's own first", () => {
    const list = connectionsList(
      overview({
        apps: [
          app("gmail"),
          app("outlook", {
            connected: true,
            accounts: [account({ label: "Účetní" })],
          }),
        ],
      }),
      null,
      "cs",
    );
    expect(ids(found(list, "POSTA", names))).toEqual(["outlook", "gmail"]);
    expect(ids(found(list, "ucetni", names))).toEqual(["outlook"]);
    expect(found(list, "posta nic-takoveho", names)).toEqual([]);
  });

  test("what was read before the person's return is still to be checked, each reading for itself", () => {
    expect(outdated(null, null)).toBe(false);
    expect(outdated(100, null)).toBe(true);
    expect(outdated(100, 99)).toBe(true);
    // The same moment does not prove it was read after the return.
    expect(outdated(100, 100)).toBe(true);
    expect(outdated(100, 101)).toBe(false);
    const checking = (old: { overview: boolean; applications: boolean }) =>
      connectionsList(
        overview({ apps: [app("notion")], custom: [server("own", {})] }),
        [application("active", "active")],
        "en",
        old,
      )
        .all.filter((entry) => entry.checking)
        .map(({ kind }) => kind);
    expect(checking({ overview: true, applications: false })).toEqual([
      "composio",
      "app",
      "server",
    ]);
    expect(checking({ overview: false, applications: true })).toEqual([
      "application",
    ]);
  });

  test("an app is said to be missing only by a reading that succeeded", () => {
    const list = connectionsList(overview(), null, "en");
    const { id } = application("off");
    const why = (
      overviewIs: "waits" | "failed" | "read",
      applicationsAre: "waits" | "failed" | "read",
      shown: typeof list | null = list,
    ) =>
      [id, "nothing"].map((each) =>
        missing(each, shown, {
          overview: overviewIs,
          applications: applicationsAre,
        }),
      );
    expect(why("read", "failed")).toEqual(["applications-failed", "absent"]);
    expect(why("read", "waits")).toEqual(["waits", "absent"]);
    expect(why("read", "read")).toEqual(["absent", "absent"]);
    expect(why("failed", "read")).toEqual(["absent", "overview-failed"]);
    expect(why("failed", "read", null)).toEqual([
      "overview-failed",
      "overview-failed",
    ]);
    expect(why("waits", "failed", null)).toEqual(["waits", "waits"]);
  });

  test("an app that cannot be verified says so beside an account that expired", () => {
    const says = (
      extra: Partial<IntegrationApp>,
      cards: readonly ApplicationCard[] = [],
    ) =>
      connectionsList(overview({ apps: [app("zoom", extra)] }), cards, "en")
        .all.filter(({ kind }) => kind === "app" || kind === "application")
        .map(saysItself);
    const accounts = [account({ state: "expired" })];
    expect(says({ connected: null, accounts })).toEqual([true]);
    expect(says({ connected: false, accounts })).toEqual([false]);
    // An Application's account says it already; what no account says is said.
    expect(says({ accounts }, [application("unknown", "unknown")])[0]).toBe(
      false,
    );
    expect(says({ accounts }, [application("unknown", "expired")])[0]).toBe(
      true,
    );
    expect(says({ accounts }, [application("pending", "active")])[0]).toBe(
      true,
    );
  });

  test("an Application offers only what the Launchpad takes in its state", () => {
    const offers = (card: ApplicationCard) =>
      entryOf(connectionsList(overview(), [card], "en"), card.id)?.accounts.map(
        ({ again, leave }) => [again, leave?.kind ?? null],
      );
    expect(offers(application("pending", "expired", "active"))).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(offers(application("unsupported", "expired"))).toEqual([
      [null, "disconnect"],
    ]);
    expect(offers(application("active", "active", "expired"))).toEqual([
      [null, "disconnect"],
      ["sign-in", "disconnect"],
    ]);
    expect(offers(application("expired", "expired"))).toEqual([
      ["sign-in", "disconnect"],
    ]);
    // All expired and still unknown: the Application did not answer.
    expect(offers(application("unknown", "expired"))).toEqual([
      [null, "disconnect"],
    ]);
    expect(offers(application("unknown", "expired", "unknown"))?.[0]).toEqual([
      "sign-in",
      "disconnect",
    ]);
  });

  test("Composio signed in but off for agents leads to its switch, not to a sign-in", () => {
    const base = overview();
    const step = (source: IntegrationsOverview["sources"]["composio"]) => {
      const entry = entryOf(
        connectionsList(
          {
            ...base,
            composio: { ...base.composio, ready: false },
            sources: { ...base.sources, composio: source },
            apps: [
              app("trello", { path: { path: "composio", signIn: true } }),
              app("notion"),
            ],
          },
          null,
          "en",
        ),
        "trello",
      );
      return entry?.kind === "app" ? entry.step : null;
    };
    expect(step("off")).toBe("tools");
    expect(step("signed-out")).toBe("connect");
  });

  test("one account that works does not hide another that waits", () => {
    const list = connectionsList(
      overview({
        apps: [
          app("airtable", { connected: true, accounts: [account()] }),
          app("notion", {
            connected: true,
            accounts: [account(), account({ state: "expired" })],
          }),
          app("zoom", {
            connected: true,
            // Not used, so nobody has to sign in to it again.
            accounts: [account(), account({ state: "expired", spare: true })],
          }),
        ],
      }),
      null,
      "en",
    );
    expect(ids(list.mine)).toEqual(["notion", "composio", "airtable", "zoom"]);
  });

  test("the handle of a sign-in that waits does not get into the screen", () => {
    const card = application("pending", "active");
    const read = readApplications({
      applications: [{ ...card, session: "b".repeat(32) }],
    });
    expect(read).toEqual([card]);
    expect(JSON.stringify(read)).not.toContain("session");
    expect(readApplications({ applications: [{ id: "no" }] })).toBeNull();
  });

  test("a source that could not be read is said, one that is only not here is not", () => {
    const at = (sources: Partial<IntegrationsOverview["sources"]>) =>
      troubles(
        overview({
          sources: { tools: "ok", executor: "ok", composio: "ok", ...sources },
        }),
      );
    expect(at({})).toEqual([]);
    expect(at({ executor: "absent", composio: "signed-out" })).toEqual([]);
    expect(at({ executor: "unavailable", composio: "unreadable" })).toEqual([
      "executor",
      "composio",
    ]);
  });

  test("no link of the screen leads to a page of the Launchpad's own", async () => {
    const root = new URL(".", import.meta.url).pathname;
    for (const file of new Bun.Glob("**/*.{ts,tsx}").scanSync(root)) {
      if (file.endsWith(".test.ts")) continue;
      const text = await Bun.file(`${root}${file}`).text();
      expect([file, text.match(/\w+Path\([^)]*\)/g)]).toEqual([file, null]);
      // An address on the Launchpad is a step page or its API.
      expect([
        file,
        [...text.matchAll(/["'`](\/(?!api\/)[a-z][^"'`\s]*)/g)]
          .map(([, path]) => path)
          .filter(
            (path) =>
              !/^\/((lazurio|step)\/connections|settings\/lazurio\/)/.test(
                path ?? "",
              ),
          ),
      ]).toEqual([file, []]);
    }
  });

  test("an agent sets up exactly the tools whose sign-in the step page does not take", () => {
    for (const tool of appTools)
      expect([tool, byAgent(tool)]).toEqual([
        tool,
        toolCatalog.find(({ name }) => name === tool)?.activation?.setup ===
          "agent",
      ]);
  });
});
