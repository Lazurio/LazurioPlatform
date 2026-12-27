// A page for tests/launchpad-catalog-recovery-browser.test.ts: the Apps home
// (catalog-panel.ts) alone, over a connection the test drops and restores.
import type { Account } from "../../src/launchpad/account";
import { createCatalogPanel } from "../../src/launchpad/catalog-panel";
import { messages } from "../../src/launchpad/messages";

const catalog = {
  kind: "catalog",
  organizations: [
    {
      directory: "example_GEN3",
      organization: "example",
      displayName: "Example Company",
      forgeLogin: "example",
      state: "current",
      issues: [],
      executable: true,
      teams: [],
      modules: [
        {
          organization: "example",
          module: "notes",
          path: "workspace/notes",
          teams: ["workspace"],
          teamsSource: "default",
          apps: [{ package: "app/package.json", kind: "runtime-declared" }],
          defaultApp: "app/package.json",
          state: "current",
          executable: true,
        },
      ],
      repositories: [],
    },
  ],
};
const account: Account = {
  openApps: "tab",
  favourites: new Map(),
  login: "ada",
  sharedApplications: [
    {
      organization: "example",
      module: "inspections",
      name: "Inspections",
      url: "https://inspections.vm-02.example.lazurio.io",
      role: "user",
      host: { login: "bob", name: "Bob Example" },
    },
  ],
  applications: [],
};

const asked = { catalog: 0, account: 0 };
let connected = true;
const panel = createCatalogPanel({
  post: async (path) => {
    if (path === "/api/catalog") asked.catalog += 1;
    if (!connected) throw new TypeError("Failed to fetch");
    return { value: structuredClone(catalog), ok: true };
  },
  get: async () => ({ value: null, ok: false }),
  // What `readAccount` answers when its own retries are spent: null.
  readAccount: async () => {
    asked.account += 1;
    return connected ? account : null;
  },
  writeAccount: async () => false,
  copy: () => messages("en"),
  setupLine: () => null,
  setupAction: () => {},
  route: () => ({ view: "home" }),
  navigate: () => {},
  loaded: () => {},
  entry: () => null,
  avatar: () => null,
  environment: () => null,
  space: () => {},
  newModule: () => {},
  checksAccess: () => false,
  dashboard: () => null,
  here: () => null,
  tabs: () => [],
  holder: () => null,
  showView: () => false,
});

const seen = () => ({
  message: document.querySelector("#catalog-status")?.textContent ?? "",
  module: document.querySelector('#catalog-body [data-kind="module"]') !== null,
  shared:
    document.querySelector('#catalog-body a[href*="inspections"]') !== null,
  asked: { ...asked },
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

Object.assign(window, {
  catalogTest: {
    async run() {
      await panel.refresh();
      await settled();
      const before = seen();
      connected = false;
      await panel.refresh();
      await settled();
      const dropped = seen();
      await panel.retry();
      await settled();
      const stillDown = seen();
      connected = true;
      await panel.retry();
      await settled();
      const back = seen();
      // The next status polls: nothing is missing, so nothing is asked.
      await panel.retry();
      await panel.retry();
      await settled();
      return { before, dropped, stillDown, back, later: seen() };
    },
  },
});
