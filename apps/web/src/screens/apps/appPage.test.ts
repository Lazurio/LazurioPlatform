import { describe, expect, test } from "bun:test";
import { appMessages } from "@lazurio/platform/launchpad/app-words";
import {
  moduleStatusView,
  parseModuleResult,
} from "@lazurio/platform/launchpad/module-view";
import type {
  Catalog,
  CatalogModule,
} from "@lazurio/platform/organizations/catalog";
import { appBuild, appProblem, titleVersion } from "./appPageView";
import { appAt, appRoute } from "./appPlace";
import { type AppsSources, appShown } from "./appsView";

const copy = appMessages("en");
const stock: CatalogModule = {
  organization: "example",
  module: "stock",
  path: "workspace/stock",
  teams: [],
  teamsSource: "default",
  apps: [{ package: "app/package.json", kind: "runtime-declared" }],
  defaultApp: "app/package.json",
  state: "current",
  executable: true,
  display: { id: "stock", title: "Stock v3", tags: [] },
};
const catalog: Catalog = {
  kind: "catalog",
  organizations: [
    {
      directory: "example_GEN3",
      organization: "example",
      displayName: "Example Works",
      forgeLogin: "example",
      state: "current",
      issues: [],
      executable: true,
      teams: [],
      modules: [stock],
      repositories: [
        {
          slug: "relay",
          path: "productionspace/relay",
          checkedOut: true,
          url: "https://github.com/example/relay",
          services: [
            { id: "relay", kind: "http", page: "http://127.0.0.1:8080/" },
          ],
        },
        {
          slug: "firmware",
          path: "productionspace/firmware",
          checkedOut: true,
          url: "https://github.com/example/firmware",
        },
      ],
      guests: [
        {
          organization: "example",
          module: "handbook",
          path: "workspace/Home_GEN3/handbook",
          homeOrganization: "Home",
          guest: true,
          checkedOut: true,
          url: null,
        },
      ],
    },
  ],
};
const sources: AppsSources = {
  catalog,
  entry: null,
  shell: null,
  account: null,
  holder: null,
  asking: false,
  favorites: () => ["m:stock"],
  saving: () => false,
  roles: () => ({ owner: false, member: false, founds: false }),
};

describe("the place of an app's page", () => {
  test("is the Launchpad's own path of it, and back", () => {
    expect(appAt("/o/example/stock")).toBe("app/example/stock");
    expect(appRoute("app/example/stock")).toEqual({
      view: "module",
      organization: "example",
      module: "stock",
    });
    // What is on GitHub has no page here.
    expect(appAt("https://github.com/example/firmware")).toBeNull();
    expect(appAt(null)).toBeNull();
  });

  test.each(["", "new", "app/", "app/example", "apps/x/y"])(
    "%p is none",
    (at) => expect(appRoute(at)).toBeNull(),
  );
});

describe("what an app's page is about", () => {
  const at = (place: string) => appShown(sources, place, copy)?.tile;

  test("an app, a shared one and a repository with services, as their cards show them", () => {
    expect(at("app/example/stock")).toMatchObject({
      kind: "module",
      name: "Stock",
      favorite: true,
    });
    expect(at("app/example/guest/home/handbook")).toMatchObject({
      kind: "guest",
      name: "handbook",
    });
    expect(at("app/example/productionspace/relay")).toMatchObject({
      kind: "repository",
      name: "relay",
    });
  });

  test.each([
    "app/example/missing",
    "app/nobody/stock",
    "app/example/productionspace/firmware",
  ])("%p is not here", (place) => expect(at(place)).toBeUndefined());
});

const status = (extra: Record<string, unknown>) => {
  const answer = parseModuleResult({
    kind: "module",
    operation: "status",
    organization: "example",
    module: "stock",
    app: "app/package.json",
    runner: "session",
    survivesLaunchpadRestart: false,
    outcome: "status",
    state: "stopped",
    healthy: false,
    service: null,
    runtime: null,
    ...extra,
  });
  if (answer === null) throw new Error("Not an answer");
  return answer;
};
const problem = (extra: Record<string, unknown>) =>
  appProblem(moduleStatusView(status(extra), copy), null, null);

describe("what the page says of an app", () => {
  test("its version is the one its title ends with, and the build it serves", () => {
    expect(titleVersion(stock)).toBe("v3");
    const { display: _, ...untitled } = stock;
    expect(titleVersion(untitled)).toBeNull();
    const old = { key: "a", commit: "1111111aaaa" };
    const current = {
      key: "b",
      commit: "2222222bbbb",
      at: "2026-12-29T10:00:00Z",
      dirty: false,
    };
    const build = (served: typeof old | null) =>
      appBuild(
        status({
          build: {
            mode: "built",
            served,
            current,
            building: null,
            failure: null,
          },
        }),
      );
    expect(build(null)).toEqual({ commit: "2222222", at: current.at });
    expect(build(old)).toEqual({ commit: "1111111", at: null });
    expect(appBuild(status({}))).toBeNull();
    expect(appBuild(null)).toBeNull();
  });

  test("a problem is what an agent can fix; an app that runs or stands has none", () => {
    expect(problem({})).toBeNull();
    expect(problem({ state: "starting" })).toBeNull();
    expect(
      problem({
        state: "running",
        healthy: true,
        runtime: { url: "http://127.0.0.1:4000/" },
      }),
    ).toBeNull();
    expect(problem({ state: "ended" })).toBe(copy.moduleEnded);
    expect(problem({ sync: { result: "blocked", reason: "dirty" } })).toBe(
      copy.moduleSyncBlockedChanges,
    );
    // One reason said twice is one.
    expect(
      appProblem(null, "It failed.", {
        state: "blocked",
        text: "It failed.",
        code: "x",
      }),
    ).toBe("It failed.");
  });
});
