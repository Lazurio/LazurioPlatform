import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { parseCatalog } from "../src/launchpad/catalog-view";
import { privatePage, shellSource } from "../src/launchpad/page";
import { startLaunchpad } from "../src/launchpad/server";
import { checkBundledPage } from "../src/launchpad/start-check";
import { readFolderCatalog } from "../src/organizations/catalog";
import { parseShell } from "../src/shell/contract";
import { shellFonts } from "../src/shell/fonts";
import { toolsEnvironmentOf } from "../src/tools/overview";
import { folderFixture, writeOrganization } from "./fixtures/catalog-folder";
import { organizationWithEntry } from "./fixtures/machine-bindings";
import { freePort } from "./fixtures/ports";

// Decision F36: `/.lazurio/shell.js` and `/.lazurio/fonts/*` are static
// assets of this executable, served like the page's own (locally without the
// token, hosted only after the gateway's admission); `/.lazurio/shell.json`
// is data, behind the same admission as every read.

const posixTest = test.skipIf(process.platform === "win32");

// The handover of a fixture Folder is the fixture's own. Without these, the
// Launchpad reads the live `/etc/lazurio/lazurio.machine.json` of the machine
// the suite runs on, for the owner's own slug, the tailnet and the services,
// so on an installed Remote Environment the host's Organization replaces the
// fixture's (#670). The fixture names none of them, as on a clean runner.
const fixtureHandover = {
  ownerKey: async () => null,
  offlineTailnet: async () => null,
  serverServices: async () => null,
};

test("the shell script defines the elements and nothing of a Folder", () => {
  expect(shellSource).toContain('customElements.define("lazurio-rail"');
  expect(shellSource).toContain("lazurio-column-head");
  expect(shellSource).toContain("/.lazurio/shell.json");
  // `<lazurio-buddy>` since decision F56: where the guide draws, which it
  // does only on a page that hands over its explanations (`provideGuides`).
  expect(shellSource).toContain('customElements.define("lazurio-buddy"');
  expect(shellSource).toContain("provideGuides");
});

posixTest(
  "locally: the script and fonts without the token, the document only with it",
  async () => {
    await folderFixture(async (folder) => {
      const app = await startLaunchpad(
        folder,
        undefined,
        undefined,
        undefined,
        fixtureHandover,
      );
      const session = new URL(app.url);
      const token = session.hash.slice(1);
      try {
        const script = await fetch(new URL("/.lazurio/shell.js", session));
        expect(script.status).toBe(200);
        expect(script.headers.get("content-type")).toContain("javascript");
        expect(await script.text()).toBe(shellSource);
        const [font] = shellFonts;
        const served = await fetch(
          new URL(`/.lazurio/fonts/${font?.file}`, session),
        );
        expect(served.status).toBe(200);
        expect(served.headers.get("content-type")).toBe("font/woff2");
        expect(
          createHash("sha256")
            .update(Buffer.from(await served.arrayBuffer()))
            .digest("hex"),
        ).toBe(
          createHash("sha256")
            .update(
              await readFile(
                join(
                  import.meta.dir,
                  "..",
                  "src/shell/vendor/fonts",
                  font?.file ?? "",
                ),
              ),
            )
            .digest("hex"),
        );
        expect(
          (await fetch(new URL("/.lazurio/fonts/../shell.json", session)))
            .status,
        ).not.toBe(200);
        expect(
          (await fetch(new URL("/.lazurio/fonts/other.woff2", session))).status,
        ).toBe(404);
        // The document: refused without the token, with a foreign Origin or
        // Host, answered with it.
        const document = new URL("/.lazurio/shell.json", session);
        expect((await fetch(document)).status).toBe(403);
        expect(
          (
            await fetch(document, {
              headers: {
                Authorization: `Bearer ${token}`,
                Origin: "https://other.example.invalid",
              },
            })
          ).status,
        ).toBe(403);
        const answer = await fetch(document, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(answer.status).toBe(200);
        expect(answer.headers.get("cache-control")).toBe("no-store");
        const shell = parseShell(await answer.json());
        expect(shell?.environments.map((entry) => entry.kind)).toEqual([
          "workstation",
        ]);
        // Every readable Organization of the fixture, once per slug, no
        // template and no unreadable one.
        expect(shell?.organizations.map((entry) => entry.slug)).toEqual([
          "alpha",
          "beta",
          "delta",
        ]);
        expect(
          (
            await fetch(document, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Origin: session.origin,
              },
              body: "{}",
            })
          ).status,
        ).toBe(405);
      } finally {
        await app.close();
      }
    });
  },
  30_000,
);

posixTest(
  "locally: whether this identity maintains a module's declared repository, GitHub's answer behind the token",
  async () => {
    await folderFixture(async (folder) => {
      await writeOrganization(folder, "omega_GEN3", {
        slug: "omega",
        forge: "omega-forge",
        state: "current",
        modules: [
          {
            id: "deals",
            slot: {
              git: { url: "git@github.com:omega-forge/deals.git" },
            },
          },
          { id: "orders" },
          {
            id: "elsewhere",
            slot: { git: { url: "https://github.com/other-org/x.git" } },
          },
        ],
      });
      // The catalog carries the module's repository page, read from its slot.
      const read = await readFolderCatalog(folder);
      const omega = read.organizations.find(
        (entry) => entry.organization === "omega",
      );
      expect(
        omega?.modules.map((module) => [module.module, module.url ?? null]),
      ).toEqual([
        ["deals", "https://github.com/omega-forge/deals"],
        ["orders", null],
        ["elsewhere", "https://github.com/other-org/x"],
      ]);
      const asked: string[] = [];
      const home = join(folder, "..", "home");
      await mkdir(join(home, "bin"), { recursive: true });
      await Bun.write(join(home, "bin", "gh"), "#!/bin/sh\nexit 1\n");
      await Bun.$`chmod 755 ${join(home, "bin", "gh")}`;
      const app = await startLaunchpad(
        folder,
        undefined,
        undefined,
        undefined,
        fixtureHandover,
        toolsEnvironmentOf(
          { PATH: join(home, "bin"), HOME: home },
          process.platform,
          async (command) => {
            asked.push(command.slice(1).join(" "));
            return {
              exitCode: 0,
              stdout: JSON.stringify({
                permissions: { admin: false, maintain: true, push: true },
              }),
              stderr: "",
            };
          },
        ),
      );
      const session = new URL(app.url);
      const token = session.hash.slice(1);
      const ask = (path: string, init: RequestInit = {}) =>
        fetch(new URL(path, session), {
          ...init,
          headers: { Authorization: `Bearer ${token}`, ...init.headers },
        });
      try {
        const path = "/api/organizations/omega/modules/deals/maintain";
        expect((await fetch(new URL(path, session))).status).toBe(403);
        const answer = await ask(path);
        expect(answer.status).toBe(200);
        expect(answer.headers.get("cache-control")).toBe("no-store");
        expect(await answer.json()).toEqual({
          kind: "module-maintain",
          maintain: true,
        });
        expect(asked).toEqual(["api repos/omega-forge/deals"]);
        // No repository declared, one outside the Organization, an unknown
        // module or Organization: no, without asking GitHub.
        for (const other of [
          "/api/organizations/omega/modules/orders/maintain",
          "/api/organizations/omega/modules/elsewhere/maintain",
          "/api/organizations/omega/modules/missing/maintain",
          "/api/organizations/nowhere/modules/deals/maintain",
        ])
          expect(await (await ask(other)).json()).toEqual({
            kind: "module-maintain",
            maintain: false,
          });
        expect(asked).toEqual(["api repos/omega-forge/deals"]);
        expect(
          (
            await ask(path, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Origin: session.origin,
              },
              body: "{}",
            })
          ).status,
        ).toBe(405);
      } finally {
        await app.close();
      }
    });
  },
  30_000,
);

posixTest(
  "hosted: the script, the fonts and the document only after the gateway's admission",
  async () => {
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "launchpad-shell-")),
    );
    const folder = join(parent, "Lazurio");
    await mkdir(folder, { mode: 0o700 });
    await mkdir(join(folder, "organizations"), { mode: 0o755 });
    await mkdir(join(folder, "personalspace"), { mode: 0o700 });
    const port = freePort();
    const preset = "hosted-organization-personal";
    const machine = organizationWithEntry(port);
    await initializeHandoverFolder(folder, {
      preset,
      machine,
      profile: presetProfile(preset, executionOs(process.platform), {
        locale: "cs",
      }),
    });
    const app = await startLaunchpad(folder, undefined, undefined, undefined, {
      fetcher: async (_url, init) =>
        new Headers(init.headers).get("cookie") ===
        "__Secure-lazurio-workspace=valid"
          ? new Response("ok")
          : new Response("no", { status: 401 }),
      ...fixtureHandover,
    });
    const base = `http://127.0.0.1:${port}`;
    const host = "launchpad.workspace.example.lazurio.io";
    const valid = { host, cookie: "__Secure-lazurio-workspace=valid" };
    try {
      for (const path of [
        "/.lazurio/shell.js",
        "/.lazurio/shell.json",
        `/.lazurio/fonts/${shellFonts[0].file}`,
      ]) {
        expect(
          (await fetch(`${base}${path}`, { headers: { host } })).status,
        ).toBe(401);
        expect(
          (
            await fetch(`${base}${path}`, {
              headers: { host, cookie: "__Secure-lazurio-workspace=forged" },
            })
          ).status,
        ).toBe(401);
        expect(
          (
            await fetch(`${base}${path}`, {
              headers: { ...valid, host: "other.example" },
            })
          ).status,
        ).toBe(401);
      }
      const script = await fetch(`${base}/.lazurio/shell.js`, {
        headers: valid,
      });
      expect(script.status).toBe(200);
      expect(await script.text()).toBe(shellSource);
      const answer = await fetch(`${base}/.lazurio/shell.json`, {
        headers: valid,
      });
      expect(answer.status).toBe(200);
      const shell = parseShell(await answer.json());
      expect(shell?.locale).toBe("cs");
      expect(shell?.environments[0]).toEqual({
        // Its base host: the machine and the Organization of its address.
        id: "workspace.example",
        // Named by its kind, never by its machine.
        label: null,
        kind: "work",
        // The Organization that owns it, by its handover, though the Folder
        // holds none yet.
        organizations: ["example"],
        assignee: null,
        apps: {
          apps: "https://launchpad.workspace.example.lazurio.io/",
          chat: "https://t3code.workspace.example.lazurio.io/",
          automate: null,
        },
      });
      // The Owner question of "+ Nový modul": behind the same admission,
      // and no for an Organization the Folder does not hold.
      const owner = `${base}/api/organizations/example/owner`;
      expect((await fetch(owner, { headers: { host } })).status).toBe(401);
      const answered = await fetch(owner, { headers: valid });
      expect(answered.status).toBe(200);
      expect(await answered.json()).toEqual({
        kind: "organization-owner",
        owner: false,
        member: false,
      });
      // The Steward's question of "Přístup k modulu" (S15): the same.
      const maintain = `${base}/api/organizations/example/modules/deals/maintain`;
      expect((await fetch(maintain, { headers: { host } })).status).toBe(401);
      const maintained = await fetch(maintain, { headers: valid });
      expect(maintained.status).toBe(200);
      expect(await maintained.json()).toEqual({
        kind: "module-maintain",
        maintain: false,
      });
    } finally {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
  30_000,
);

posixTest(
  "hosted at an address without a base host: no shell document, the page still serves",
  async () => {
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "launchpad-shell-")),
    );
    const folder = join(parent, "Lazurio");
    await mkdir(folder, { mode: 0o700 });
    await mkdir(join(folder, "organizations"), { mode: 0o755 });
    await mkdir(join(folder, "personalspace"), { mode: 0o700 });
    const port = freePort();
    const preset = "hosted-organization-personal";
    // An entry Machines would not issue (not `<app>.<base>.lazurio.io`): its
    // Environment has no identity, so the document fails closed instead of
    // falling back to the Machine name.
    await initializeHandoverFolder(folder, {
      preset,
      machine: organizationWithEntry(port, "example.com"),
      profile: presetProfile(preset, executionOs(process.platform), {
        locale: "cs",
      }),
    });
    const app = await startLaunchpad(folder, undefined, undefined, undefined, {
      fetcher: async () => new Response("ok"),
      ...fixtureHandover,
    });
    const base = `http://127.0.0.1:${port}`;
    const valid = {
      host: "launchpad.example.com",
      cookie: "__Secure-lazurio-workspace=valid",
    };
    try {
      const answer = await fetch(`${base}/.lazurio/shell.json`, {
        headers: valid,
      });
      expect(answer.status).toBe(500);
      expect(await answer.json()).toEqual({ error: "operation-failed" });
      expect((await fetch(`${base}/`, { headers: valid })).status).toBe(200);
      expect(
        (await fetch(`${base}/.lazurio/shell.js`, { headers: valid })).status,
      ).toBe(200);
    } finally {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
  30_000,
);

posixTest(
  "valid but long declarations keep the shell document and the page's catalog readable",
  async () => {
    await folderFixture(async (folder) => {
      // A display name the manifest admits (nonblank, a tab inside, longer
      // than the shell's 128) and an app whose valid runtime declaration has
      // an id and a tag longer than the page's catalog bounds.
      await writeOrganization(folder, "longname_GEN3", {
        slug: "longname",
        state: "current",
        displayName: `Long\t${"N".repeat(129)}`,
        modules: [
          {
            id: "orders",
            runtime: {
              id: "o".repeat(140),
              title: "Orders v2",
              tags: ["a".repeat(129), "sales"],
            },
          },
        ],
      });
      // Characters outside the Basic Multilingual Plane: 65 of them are 130
      // UTF-16 units, past the contract's 128.
      await writeOrganization(folder, "wide_GEN3", {
        slug: "wide",
        state: "current",
        displayName: "\u{1F680}".repeat(65),
        modules: [{ id: "site" }],
      });
      const app = await startLaunchpad(
        folder,
        undefined,
        undefined,
        undefined,
        fixtureHandover,
      );
      const session = new URL(app.url);
      const token = session.hash.slice(1);
      try {
        const answer = await fetch(new URL("/.lazurio/shell.json", session), {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(answer.status).toBe(200);
        const shell = parseShell(await answer.json());
        const name = shell?.organizations.find(
          (entry) => entry.slug === "longname",
        )?.name;
        expect(name).toBe(`Long ${"N".repeat(123)}`);
        expect(name?.length).toBe(128);
        // Cut between characters, never inside one: 64 whole ones.
        expect(
          shell?.organizations.find((entry) => entry.slug === "wide")?.name,
        ).toBe("\u{1F680}".repeat(64));
        const catalog = await fetch(new URL("/api/catalog", session), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: session.origin,
            Authorization: `Bearer ${token}`,
          },
          body: "{}",
        });
        expect(catalog.status).toBe(200);
        const parsed = parseCatalog(await catalog.json());
        expect(parsed).not.toBeNull();
        const display = parsed?.organizations
          .find((entry) => entry.organization === "longname")
          ?.modules.find((entry) => entry.module === "orders")?.display;
        expect(display?.title).toBe("Orders v2");
        expect(display?.id).toBe("o".repeat(128));
        expect(display?.tags).toEqual(["sales"]);
      } finally {
        await app.close();
      }
    });
  },
  30_000,
);

test("a bundle that does not serve the shell script does not start", async () => {
  // The page and the script serve from this executable's bundle.
  expect(await privatePage(checkBundledPage)).toBe(true);
  expect(
    await checkBundledPage(async (path) =>
      path === "/.lazurio/shell.js"
        ? new Response("not-found", { status: 404 })
        : new Response('<html><script src="/x.js"></script></html>', {
            headers: { "content-type": "text/html" },
          }),
    ),
  ).toBe(false);
});
