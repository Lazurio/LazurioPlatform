import { describe, expect, test } from "bun:test";
import type { ApplicationCard } from "@lazurio/platform/integrations/applications";
import type {
  CustomServer,
  IntegrationAccount,
  IntegrationApp,
  IntegrationsOverview,
} from "@lazurio/platform/integrations/model";
import {
  connectionsList,
  connectionsPlace,
  type Entry,
  entryOf,
  type Field,
  fields,
  found,
  placeOf,
  troubles,
} from "./connectionsView";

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
        ],
      }),
      null,
      "en",
    );
    expect(ids(list.mine)).toEqual([
      "zoom",
      "broken",
      "ends",
      "composio",
      "notion",
      "works",
    ]);
    const reconnects = list.mine.flatMap((entry) =>
      entry.kind === "server" && entry.reconnect ? [entry.id] : [],
    );
    expect(reconnects).toEqual(["ends"]);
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
    const page = { kind: "disconnect", href: "/integrations/app/zoom" };
    expect(leave(false, {})).toEqual(page as never);
    expect(leave(true, { path: "composio", manage })).toEqual(page as never);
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
});
