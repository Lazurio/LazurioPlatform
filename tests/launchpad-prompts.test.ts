import { afterEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import {
  newModulePrompt,
  newModuleRequestPrompt,
  newPersonalModulePrompt,
  newPrivateModulePrompt,
} from "../src/launchpad/apps-view";
import {
  chatTakesPromptsAt,
  createChatPromptCheck,
  t3Version,
} from "../src/launchpad/chat";
import type { AuthFetcher } from "../src/launchpad/hosted-trust";
import {
  type MarketplaceCatalog,
  type MarketplaceOffer,
  parseMarketplaceIndex,
} from "../src/launchpad/marketplace";
import type { MarketplaceRegistry } from "../src/launchpad/marketplace-registry";
import { messages } from "../src/launchpad/messages";
import {
  audienceAdmits,
  type BoundOrganization,
  isOrganizationPrompt,
  isPromptId,
  personalModuleDocument,
  promptAudience,
  promptDocument,
  promptOrganization,
  promptScope,
} from "../src/launchpad/prompts";
import { startLaunchpad } from "../src/launchpad/server";
import type {
  Catalog,
  CatalogOrganization,
} from "../src/organizations/catalog";
import type { ToolRunner } from "../src/tools/status";
import {
  folderFixture,
  writeOrganization,
  writePersonalspaceModule,
} from "./fixtures/catalog-folder";
import {
  checkoutWithOrigin,
  contentHost,
  createWorld,
  presetFolder,
  stubGitHub,
  type World,
} from "./fixtures/content-world";
import {
  organizationWithEntry,
  personalWithEntry,
} from "./fixtures/machine-bindings";
import unreleasedIndex from "./fixtures/marketplace-index-unreleased.json";
import { freePort } from "./fixtures/ports";

// "+ Nový modul" opens Chat with a prepared prompt (Lazurio/t3code#35): the
// Launchpad serves `GET /.lazurio/prompts/<id>?org=<login>` only to whom the
// prompt names (the tile's Owner rule), the same 404 to anyone else; the
// link carries the id and the login, never the text; and the page hands the
// prompt over by link only where this Environment's T3 Code takes it,
// otherwise through the clipboard.

const cs = messages("cs");
const en = messages("en");

let world: World | undefined;
let closing: (() => Promise<unknown>) | undefined;
async function closeLaunchpad() {
  await closing?.();
  closing = undefined;
}
afterEach(async () => {
  await closeLaunchpad();
  await world?.close();
  world = undefined;
});

function organization(directory: string): CatalogOrganization;
function organization(directory: string, forgeLogin: string): BoundOrganization;
function organization(
  directory: string,
  forgeLogin?: string,
): CatalogOrganization {
  return {
    directory,
    organization: directory.replace(/_GEN3$/, ""),
    displayName: "Example Company",
    ...(forgeLogin === undefined ? {} : { forgeLogin }),
    state: "current",
    issues: [],
    executable: true,
    teams: [],
    modules: [],
    repositories: [],
  };
}

test("the prompts: new-module for the Organization's Owner, new-module-request for its member, new-personal-module for the Personalspace's holder in the Folder's root", () => {
  expect(isPromptId("new-module")).toBe(true);
  expect(isPromptId("new-module-request")).toBe(true);
  expect(promptAudience("new-module-request")).toBe("organization-member");
  expect(isOrganizationPrompt("new-module-request")).toBe(true);
  // A role reaches exactly its own audience, and no role none.
  for (const [audience, role, admitted] of [
    ["organization-owner", "admin", true],
    ["organization-owner", "member", false],
    ["organization-owner", null, false],
    ["organization-member", "member", true],
    ["organization-member", "admin", false],
    ["organization-member", null, false],
    ["organization-founder", "member", false],
  ] as const)
    expect([audience, role, audienceAdmits(audience, role)]).toEqual([
      audience,
      role,
      admitted,
    ]);
  // A private module only for a Member whom the Organization lets found one.
  expect(promptAudience("new-private-module")).toBe("organization-founder");
  for (const [role, admitted] of [
    ["member", true],
    ["admin", false],
    [null, false],
  ] as const)
    expect([role, audienceAdmits("organization-founder", role, true)]).toEqual([
      role,
      admitted,
    ]);
  for (const id of ["other", "New-Module", "__proto__", "constructor", ""])
    expect([id, isPromptId(id)]).toEqual([id, false]);
  expect(promptAudience("new-module")).toBe("organization-owner");
  expect(isPromptId("new-personal-module")).toBe(true);
  expect(promptAudience("new-personal-module")).toBe("personalspace-holder");
  expect(promptScope("new-personal-module")).toBe("folder");
  expect(isOrganizationPrompt("new-personal-module")).toBe(false);
});

test("the personal module's document: only for the holder's own login, letter case ignored, in the Folder's root", () => {
  const held = {
    kind: "held",
    login: "Example",
    directory: "/home/x/Lazurio/personalspace/Example_GEN3",
  } as const;
  for (const login of ["Example", "example", "EXAMPLE"])
    expect(personalModuleDocument("/home/x/Lazurio", held, login, cs)).toEqual({
      schema: "lazurio.prompt.v1",
      id: "new-personal-module",
      // The login as GitHub spells it, not as the link does.
      text: newPersonalModulePrompt("Example", cs),
      cwd: "/home/x/Lazurio",
    });
  expect(
    personalModuleDocument("relative/Lazurio", held, "example", en)?.cwd,
  ).toStartWith("/");
  for (const login of ["someone", "examples", "a/b", "-x", ""])
    expect([
      login,
      personalModuleDocument("/home/x/Lazurio", held, login, cs),
    ]).toEqual([login, null]);
  for (const holder of [
    { kind: "absent" },
    { kind: "blocked", reason: "personalspace-foreign", login: "example" },
    { kind: "blocked", reason: "github-identity-mismatch", login: "example" },
    { kind: "blocked", reason: "personalspace-unverified", login: null },
  ] as const)
    expect(
      personalModuleDocument("/home/x/Lazurio", holder, "example", cs),
    ).toBeNull();
});

test("the Organization a login names: exactly one bound to it, case-insensitively", () => {
  const example = organization("example_GEN3", "Example-Org");
  const catalog: Catalog = {
    kind: "catalog",
    organizations: [
      example,
      organization("unbound_GEN3"),
      organization("twin_GEN3", "twin"),
      organization("twin-copy_GEN3", "Twin"),
    ],
    personalspace: organization("personalspace", "personal-login"),
  };
  expect(promptOrganization(catalog, "example-org")).toBe(example);
  expect(promptOrganization(catalog, "Example-Org")).toBe(example);
  for (const login of [
    "twin",
    "unknown",
    "personal-login",
    "unbound",
    "-bad",
    "a/b",
    "",
    "x".repeat(40),
  ])
    expect([login, promptOrganization(catalog, login)]).toEqual([login, null]);
});

test("the document: the brief in the person's language, opened in the Lazurio Folder's root (root decision 0189), absolute", () => {
  const example = organization("example_GEN3", "Example-Org");
  const document = promptDocument("new-module", "/home/x/Lazurio", example, cs);
  expect(document).toEqual({
    schema: "lazurio.prompt.v1",
    id: "new-module",
    text: newModulePrompt("Example Company", "Example-Org", cs),
    cwd: "/home/x/Lazurio",
  });
  expect(
    promptDocument("new-module", "relative/Lazurio", example, cs).cwd,
  ).toStartWith("/");
});

test("Chat takes a prompt by link on a Lazurio release or preview", () => {
  for (const version of [
    "0.1.2-lazurio.3",
    "0.1.10-lazurio.2",
    "0.1.0-preview.20261019.2",
    "v0.1.2-lazurio.3",
    "1.0.0-lazurio.1",
    // From 1.0.0 on Lazurio Chat has a number of its own.
    "1.0.0",
    "v1.0.1",
    "12.3.4",
  ])
    expect([version, chatTakesPromptsAt(version)]).toEqual([version, true]);
  for (const version of [
    // Vanilla upstream and anything else: no.
    "0.1.2",
    "0.9.0",
    "1.0.0-rc.1",
    "1.0",
    "0.1.2-nightly.20261101.1",
    "0.1.2-lazurio",
    "0.1.2-preview.2026101.1",
    "lazurio",
    "",
  ])
    expect([version, chatTakesPromptsAt(version)]).toEqual([version, false]);
  expect(t3Version("t3 v0.1.2-lazurio.3\n")).toBe("0.1.2-lazurio.3");
  expect(t3Version("0.1.3-preview.20261101.3")).toBe(
    "0.1.3-preview.20261101.3",
  );
  expect(t3Version("t3 v0.1.2")).toBe("0.1.2");
  expect(t3Version("t3 v1.0.0\n")).toBe("1.0.0");
  expect(t3Version("t3 v0.1.2-lazurio.3 v0.1.3-lazurio.1")).toBeNull();
  expect(t3Version("something else")).toBeNull();
});

async function withLauncher(
  answer: Awaited<ReturnType<ToolRunner>> | (() => never),
  run: (
    check: ReturnType<typeof createChatPromptCheck>,
    calls: string[][],
    clock: { now: number },
  ) => Promise<void>,
  launcher = true,
) {
  const home = await mkdtemp(join(tmpdir(), "chat-prompts-"));
  try {
    await mkdir(join(home, "bin"));
    if (launcher)
      await writeFile(join(home, "bin", "t3"), "#!/bin/sh\nexit 1\n", {
        mode: 0o755,
      });
    const calls: string[][] = [];
    const clock = { now: 1_000 };
    const check = createChatPromptCheck(
      {
        path: join(home, "bin"),
        home,
        platform: process.platform,
        run: async (command) => {
          calls.push([...command.slice(1)]);
          return typeof answer === "function" ? answer() : answer;
        },
      },
      () => clock.now,
    );
    await run(check, calls, clock);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

test("the Environment's own t3 answers, kept five minutes; every failure is no", async () => {
  await withLauncher(
    { exitCode: 0, stdout: "t3 v0.1.2-lazurio.3\n", stderr: "" },
    async (check, calls, clock) => {
      expect(await check.accepted()).toBe(true);
      expect(await check.accepted()).toBe(true);
      expect(calls).toEqual([["--version"]]);
      clock.now += 5 * 60_000 + 1;
      expect(await check.accepted()).toBe(true);
      expect(calls).toHaveLength(2);
    },
  );
  for (const answer of [
    { exitCode: 0, stdout: "t3 v0.1.2\n", stderr: "" },
    { exitCode: 1, stdout: "t3 v0.1.2-lazurio.3\n", stderr: "" },
    { exitCode: 0, stdout: "not a version", stderr: "" },
    "timeout" as const,
    () => {
      throw new Error("spawn failed");
    },
  ])
    await withLauncher(answer, async (check) => {
      expect(await check.accepted()).toBe(false);
    });
  await withLauncher(
    { exitCode: 0, stdout: "t3 v0.1.2-lazurio.3\n", stderr: "" },
    async (check, calls) => {
      expect(await check.accepted()).toBe(false);
      expect(calls).toEqual([]);
    },
    false,
  );
});

// A hosted Launchpad of a personal work Environment whose Folder holds the
// Organization `example` bound to the GitHub login `Example-Org`. Its `gh`
// answers the membership question as `owner` says and its `t3` prints
// `version`; both are recorded.
async function hostedLaunchpad(
  owner: boolean,
  version: string,
  marketplace?: MarketplaceRegistry,
  audience = false,
) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "launchpad-prompts-")),
  );
  const home = join(parent, "home");
  const bin = join(home, ".local", "bin");
  await mkdir(bin, { recursive: true, mode: 0o700 });
  for (const tool of ["gh", "t3"])
    await writeFile(join(bin, tool), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await writeOrganization(folder, "example_GEN3", {
    slug: "example",
    state: "current",
    forge: "Example-Org",
    modules: [{ id: "deals" }],
  });
  const preset = "hosted-organization-personal";
  const machine = organizationWithEntry(
    freePort(),
    undefined,
    false,
    false,
    audience,
  );
  const entry = machine.entry;
  if (entry === undefined) throw new Error("The fixture has an entry");
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, executionOs(process.platform), {
      locale: "cs",
    }),
  });
  const fetcher: AuthFetcher = async (_url, init) =>
    new Headers(init.headers).get("cookie") ===
    "__Secure-lazurio-workspace=valid"
      ? new Response("ok")
      : new Response("no", { status: 401 });
  const calls: string[][] = [];
  const run: ToolRunner = async (command) => {
    calls.push([...command.slice(1)]);
    if (command[1] === "api")
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          state: "active",
          role: owner ? "admin" : "member",
        }),
        stderr: "",
      };
    if (command[1] === "--version")
      return { exitCode: 0, stdout: `t3 v${version}\n`, stderr: "" };
    return { exitCode: 1, stdout: "", stderr: "" };
  };
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    { fetcher },
    { path: bin, home, platform: process.platform, run },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    marketplace,
  );
  const base = `http://127.0.0.1:${entry.listenPort}`;
  const host = new URL(entry.externalOrigin).host;
  return {
    folder,
    base,
    host,
    entry,
    calls,
    valid: { host, cookie: "__Secure-lazurio-workspace=valid" },
    async close() {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

test("hosted: a Marketplace adoption follows the offers the registry gives, and /api/marketplace answers them", async () => {
  // The registry's index at one commit, where only Presentations' release
  // is published: the fixture index, which has none, with that release
  // (plan DEV-6593, marketplace-registry.ts).
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const offers = parseMarketplaceIndex({
    ...unreleasedIndex,
    offers: unreleasedIndex.offers.map((offer) =>
      offer.id === "presentations"
        ? {
            ...offer,
            releases: offer.releases.map((release) => ({
              ...release,
              commit,
            })),
          }
        : offer,
    ),
  }) as readonly MarketplaceOffer[];
  let catalog: MarketplaceCatalog = {
    source: "registry" as const,
    commit: "f".repeat(40),
    offers,
  };
  let reads = 0;
  let checking = false;
  const registry: MarketplaceRegistry = {
    current: () => catalog,
    read: async () => {
      reads += 1;
      return catalog;
    },
    checking: () => checking,
    catalogs: () => served,
  };
  // The catalogs the prompt route serves (marketplace-registry.ts).
  let served: readonly MarketplaceCatalog[] = [catalog];
  const release = "f".repeat(12);
  const hosted = await hostedLaunchpad(true, "0.1.2-lazurio.3", registry);
  try {
    const { base, valid } = hosted;
    for (const seed of ["empty", "sample"]) {
      const answer = await fetch(
        `${base}/.lazurio/prompts/marketplace-presentations-${seed}-${release}?org=example-org`,
        { headers: valid },
      );
      expect(answer.status).toBe(200);
      const document = (await answer.json()) as { id: string; text: string };
      expect(document.id).toBe(`marketplace-presentations-${seed}-${release}`);
      expect(document.text).toContain(commit);
      expect(document.text).toContain("LazurioTemplates/presentations");
    }
    // Mission Control has no published release, so it is not shown and
    // its prompt is the same 404; so is an id without its catalog.
    for (const id of [
      `marketplace-mission-control-empty-${release}`,
      "marketplace-presentations-empty",
    ]) {
      const pending = await fetch(
        `${base}/.lazurio/prompts/${id}?org=example-org`,
        { headers: valid },
      );
      expect(pending.status).toBe(404);
    }
    const read = await fetch(`${base}/api/marketplace`, {
      method: "POST",
      headers: {
        ...valid,
        origin: hosted.entry.externalOrigin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(read.status).toBe(200);
    const answer = (await read.json()) as {
      source: string;
      commit: string;
      offers: { id: string; release: { commit: string | null } }[];
    };
    expect(answer.source).toBe("registry");
    expect(answer.commit).toBe("f".repeat(40));
    expect(
      answer.offers.map((offer) => [offer.id, offer.release.commit]),
    ).toEqual([["presentations", commit]]);
    expect((answer as { checking?: unknown }).checking).toBe(false);
    // Each answer asks the registry for what the page shows now; an id
    // without a release is no adoption's and asks nothing.
    expect(reads).toBe(4);

    // The registry moves to a newer catalog after the page showed this one
    // and before Chat fetched the brief. While the Launchpad still serves
    // the catalog shown, its id gets exactly that catalog's brief, never
    // the newer release; the newer catalog's id gets the newer one.
    const newer = "fedcba9876543210fedcba9876543210fedcba98";
    const shown = catalog;
    catalog = {
      source: "registry",
      commit: "e".repeat(40),
      offers: offers.map((offer) => ({
        ...offer,
        release: { ...offer.release, commit: newer },
        releases: [{ ...offer.release, commit: newer, version: "9.0.0" }],
      })),
    };
    served = [catalog, shown];
    checking = true;
    const kept = await fetch(
      `${base}/.lazurio/prompts/marketplace-presentations-empty-${release}?org=example-org`,
      { headers: valid },
    );
    expect(kept.status).toBe(200);
    const keptText = ((await kept.json()) as { text: string }).text;
    expect(keptText).toContain(commit);
    expect(keptText).not.toContain(newer);
    const fresh = await fetch(
      `${base}/.lazurio/prompts/marketplace-presentations-empty-${"e".repeat(12)}?org=example-org`,
      { headers: valid },
    );
    expect(fresh.status).toBe(200);
    expect(((await fresh.json()) as { text: string }).text).toContain(newer);
    // Once the catalog shown is no longer served, its id is the same 404.
    served = [catalog];
    const stale = await fetch(
      `${base}/.lazurio/prompts/marketplace-presentations-empty-${release}?org=example-org`,
      { headers: valid },
    );
    expect(stale.status).toBe(404);
    // While the registry is being asked, the page is told so.
    const during = await fetch(`${base}/api/marketplace`, {
      method: "POST",
      headers: {
        ...valid,
        origin: hosted.entry.externalOrigin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(((await during.json()) as { checking: boolean }).checking).toBe(
      true,
    );
  } finally {
    await hosted.close();
  }
});

test("hosted: a member's request for a template only for a member of that Organization; an Owner adopts it", async () => {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const offers = parseMarketplaceIndex({
    ...unreleasedIndex,
    offers: unreleasedIndex.offers.map((offer) =>
      offer.id === "presentations"
        ? {
            ...offer,
            releases: offer.releases.map((release) => ({
              ...release,
              commit,
            })),
          }
        : offer,
    ),
  }) as readonly MarketplaceOffer[];
  const catalog: MarketplaceCatalog = {
    source: "registry",
    commit: "f".repeat(40),
    offers,
  };
  const registry: MarketplaceRegistry = {
    current: () => catalog,
    read: async () => catalog,
    checking: () => false,
    catalogs: () => [catalog],
  };
  const id = `request-presentations-empty-${"f".repeat(12)}`;
  const member = await hostedLaunchpad(false, "0.1.2-lazurio.3", registry);
  try {
    const answer = await fetch(
      `${member.base}/.lazurio/prompts/${id}?org=example-org`,
      { headers: member.valid },
    );
    expect(answer.status).toBe(200);
    const document = (await answer.json()) as { id: string; text: string };
    expect(document.id).toBe(id);
    expect(document.text).toContain("`admin-request`");
    expect(document.text).toContain(commit);
    expect(document.text).toContain("LazurioTemplates/presentations");
    // A catalog no longer served, or an offer that is none, as an adoption.
    for (const other of [
      `request-presentations-empty-${"e".repeat(12)}`,
      `request-other-empty-${"f".repeat(12)}`,
    ]) {
      const refused = await fetch(
        `${member.base}/.lazurio/prompts/${other}?org=example-org`,
        { headers: member.valid },
      );
      expect([other, refused.status]).toEqual([other, 404]);
    }
  } finally {
    await member.close();
  }
  const owner = await hostedLaunchpad(true, "0.1.2-lazurio.3", registry);
  try {
    const refused = await fetch(
      `${owner.base}/.lazurio/prompts/${id}?org=example-org`,
      { headers: owner.valid },
    );
    expect(refused.status).toBe(404);
  } finally {
    await owner.close();
  }
}, 30_000);

test("hosted: the prompt for the Organization's Owner, behind the gateway's admission, never cached", async () => {
  const hosted = await hostedLaunchpad(true, "0.1.2-lazurio.3");
  try {
    const { base, host, valid, folder, calls } = hosted;
    const path = `${base}/.lazurio/prompts/new-module?org=example-org`;
    expect((await fetch(path, { headers: { host } })).status).toBe(401);
    expect(calls).toEqual([]);
    const answer = await fetch(path, { headers: valid });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(answer.headers.get("content-type")).toStartWith("application/json");
    expect(await answer.json()).toEqual({
      schema: "lazurio.prompt.v1",
      id: "new-module",
      text: newModulePrompt("Example Company", "Example-Org", cs),
      cwd: folder,
    });
    // GitHub's own answer for the login the manifest binds.
    expect(calls).toEqual([["api", "user/memberships/orgs/Example-Org"]]);
    // Only GET.
    const posted = await fetch(path, {
      method: "POST",
      headers: {
        ...valid,
        origin: hosted.entry.externalOrigin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(posted.status).toBe(405);
    // Anything else is the same 404, and says nothing more.
    for (const other of [
      "/.lazurio/prompts/other?org=example-org",
      "/.lazurio/prompts/new-module?org=unknown",
      "/.lazurio/prompts/new-module",
      "/.lazurio/prompts/new-module?org=example-org&text=hello",
      "/.lazurio/prompts/new-module?org=example-org&org=example-org",
      "/.lazurio/prompts/new-module?org=a%2Fb",
      // The Marketplace's adoption, while its release is not recorded
      // (plan DEV-6593).
      "/.lazurio/prompts/marketplace-presentations-empty?org=example-org",
      "/.lazurio/prompts/marketplace-presentations-sample?org=example-org",
      "/.lazurio/prompts/marketplace-other-empty?org=example-org",
    ]) {
      const refused = await fetch(`${base}${other}`, { headers: valid });
      expect([other, refused.status, await refused.json()]).toEqual([
        other,
        404,
        { error: "not-found" },
      ]);
    }
    // Chat on this Environment takes the prompt by link: its own t3 says
    // so.
    const handoff = await fetch(`${base}/api/chat/prompt-handoff`, {
      headers: valid,
    });
    expect(await handoff.json()).toEqual({
      kind: "chat-prompt-handoff",
      accepted: true,
    });
    expect(calls.at(-1)).toEqual(["--version"]);
    expect(
      (await fetch(`${base}/api/chat/prompt-handoff`, { headers: { host } }))
        .status,
    ).toBe(401);
  } finally {
    await hosted.close();
  }
}, 30_000);

test("hosted: a member gets the request to the Organization Admin and never the Organization Admin's prompt, an Owner the other way round", async () => {
  const promptAt = (hosted: { base: string; valid: HeadersInit }, id: string) =>
    fetch(`${hosted.base}/.lazurio/prompts/${id}?org=example-org`, {
      headers: hosted.valid,
    });
  const member = await hostedLaunchpad(false, "0.1.2-lazurio.3");
  try {
    const answer = await promptAt(member, "new-module-request");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      schema: "lazurio.prompt.v1",
      id: "new-module-request",
      text: newModuleRequestPrompt("Example Company", "Example-Org", cs),
      cwd: member.folder,
    });
    const refused = await promptAt(member, "new-module");
    expect([refused.status, await refused.json()]).toEqual([
      404,
      { error: "not-found" },
    ]);
    // The page's question says the same.
    const role = await fetch(`${member.base}/api/organizations/example/owner`, {
      headers: member.valid,
    });
    expect(await role.json()).toEqual({
      kind: "organization-owner",
      owner: false,
      member: true,
      founds: false,
    });
  } finally {
    await member.close();
  }
  const owner = await hostedLaunchpad(true, "0.1.2-lazurio.3");
  try {
    expect((await promptAt(owner, "new-module")).status).toBe(200);
    const refused = await promptAt(owner, "new-module-request");
    expect([refused.status, await refused.json()]).toEqual([
      404,
      { error: "not-found" },
    ]);
    const role = await fetch(`${owner.base}/api/organizations/example/owner`, {
      headers: owner.valid,
    });
    expect(await role.json()).toEqual({
      kind: "organization-owner",
      owner: true,
      member: false,
      founds: false,
    });
  } finally {
    await owner.close();
  }
}, 30_000);

test("hosted: a Member is offered a private module only where the Organization's checkout says so, and its Owner never", async () => {
  for (const [value, founds] of [
    ["service", true],
    ["private", true],
    ["team", false],
  ] as const)
    for (const owner of [false, true]) {
      const hosted = await hostedLaunchpad(owner, "0.1.2-lazurio.3");
      try {
        const path = join(
          hosted.folder,
          "organizations",
          "example_GEN3",
          "lazurio.organization.json",
        );
        const declaration = JSON.parse(await readFile(path, "utf8"));
        declaration.governance = {
          ...declaration.governance,
          member_applications: value,
        };
        await writeFile(path, JSON.stringify(declaration));
        const expected = founds && !owner;
        const role = await fetch(
          `${hosted.base}/api/organizations/example/owner`,
          { headers: hosted.valid },
        );
        expect(await role.json()).toMatchObject({ founds: expected });
        const answer = await fetch(
          `${hosted.base}/.lazurio/prompts/new-private-module?org=example-org`,
          { headers: hosted.valid },
        );
        expect(answer.status).toBe(expected ? 200 : 404);
        if (expected)
          expect(await answer.json()).toMatchObject({
            id: "new-private-module",
            text: newPrivateModulePrompt("Example Company", "Example-Org", cs),
          });
        const kept = await fetch(`${hosted.base}/api/prompts/brief`, {
          method: "POST",
          headers: {
            ...hosted.valid,
            origin: hosted.entry.externalOrigin,
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            id: "new-private-module",
            org: "Example-Org",
            description: "Evidence reklamací.",
          }),
        });
        expect(kept.status).toBe(expected ? 200 : 404);
      } finally {
        await hosted.close();
      }
    }
}, 60_000);

test("hosted: a public Environment's visitors are nobody's members, whatever its account answers", async () => {
  const open = await hostedLaunchpad(false, "0.1.2-lazurio.3", undefined, true);
  try {
    const role = await fetch(`${open.base}/api/organizations/example/owner`, {
      headers: open.valid,
    });
    expect(await role.json()).toEqual({
      kind: "organization-owner",
      owner: false,
      member: false,
      founds: false,
    });
    const refused = await fetch(
      `${open.base}/.lazurio/prompts/new-module-request?org=example-org`,
      { headers: open.valid },
    );
    expect(refused.status).toBe(404);
  } finally {
    await open.close();
  }
}, 30_000);

test("hosted: a description reaches Chat as a brief, kept only for whom the prompt names, the audience asked again at the read", async () => {
  const leave = (
    hosted: Awaited<ReturnType<typeof hostedLaunchpad>>,
    body: unknown,
  ) =>
    fetch(`${hosted.base}/api/prompts/brief`, {
      method: "POST",
      headers: {
        ...hosted.valid,
        origin: hosted.entry.externalOrigin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const description = "Chci přehled reklamací.";
  const owner = await hostedLaunchpad(true, "0.1.2-lazurio.3");
  try {
    const kept = await leave(owner, {
      id: "new-module",
      org: "Example-Org",
      description,
    });
    expect(kept.status).toBe(200);
    const { kind, id } = (await kept.json()) as { kind: string; id: string };
    expect(kind).toBe("prompt-brief");
    expect(id).toMatch(/^new-module-[0-9a-f]{32}$/);
    const read = await fetch(
      `${owner.base}/.lazurio/prompts/${id}?org=example-org`,
      { headers: owner.valid },
    );
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(await read.json()).toEqual({
      schema: "lazurio.prompt.v1",
      id,
      text: newModulePrompt("Example Company", "Example-Org", cs, description),
      cwd: owner.folder,
    });
    // A later hand-over of the same person has its own id, and the earlier
    // Chat that comes back reads its own words.
    const later = await leave(owner, {
      id: "new-module",
      org: "Example-Org",
      description: "Chci přehled faktur.",
    });
    const second = ((await later.json()) as { id: string }).id;
    expect(second).not.toBe(id);
    const textOf = async (prompt: string) =>
      (
        (await (
          await fetch(
            `${owner.base}/.lazurio/prompts/${prompt}?org=example-org`,
            { headers: owner.valid },
          )
        ).json()) as { text: string }
      ).text;
    expect(await textOf(second)).toContain("Chci přehled faktur.");
    expect(await textOf(id)).toContain(description);
    expect(await textOf(id)).not.toContain("Chci přehled faktur.");
    // Its key names it: another login or an unknown key is the same 404,
    // and the plain prompt stays as it was.
    for (const path of [
      `/.lazurio/prompts/${id}?org=other`,
      `/.lazurio/prompts/${id}`,
      `/.lazurio/prompts/new-module-${"0".repeat(32)}?org=example-org`,
    ]) {
      const refused = await fetch(`${owner.base}${path}`, {
        headers: owner.valid,
      });
      expect([path, refused.status]).toEqual([path, 404]);
    }
    // What is not a description, and a prompt that takes none.
    for (const body of [
      { id: "new-module", org: "Example-Org", description: "  " },
      { id: "new-module", org: "Example-Org", description: 1 },
      { id: "prepare-content", org: "Example-Org", description },
      { id: "new-module", org: 1, description },
    ])
      expect((await leave(owner, body)).status).toBe(400);
    expect(
      (
        await leave(owner, {
          id: "new-module",
          org: "Example-Org",
          description,
          extra: 1,
        })
      ).status,
    ).toBe(400);
    // The Organization Admin's own prompt only: the member's is another's, and an
    // unknown Organization none.
    for (const body of [
      { id: "new-module-request", org: "Example-Org", description },
      { id: "new-module", org: "unknown", description },
      { id: "new-personal-module", org: "example", description },
    ])
      expect((await leave(owner, body)).status).toBe(404);
    // Behind the admission of every write.
    const outside = await fetch(`${owner.base}/api/prompts/brief`, {
      method: "POST",
      headers: { host: owner.host, "content-type": "application/json" },
      body: JSON.stringify({
        id: "new-module",
        org: "Example-Org",
        description,
      }),
    });
    expect(outside.status).toBe(401);
  } finally {
    await owner.close();
  }
  const member = await hostedLaunchpad(false, "0.1.2-lazurio.3");
  try {
    expect(
      (
        await leave(member, {
          id: "new-module",
          org: "Example-Org",
          description,
        })
      ).status,
    ).toBe(404);
    const kept = await leave(member, {
      id: "new-module-request",
      org: "Example-Org",
      description,
    });
    expect(kept.status).toBe(200);
    const { id } = (await kept.json()) as { id: string };
    const read = await fetch(
      `${member.base}/.lazurio/prompts/${id}?org=example-org`,
      { headers: member.valid },
    );
    expect(((await read.json()) as { text: string }).text).toBe(
      newModuleRequestPrompt("Example Company", "Example-Org", cs, description),
    );
  } finally {
    await member.close();
  }
}, 30_000);

test("hosted: not an Owner, the same 404; a vanilla upstream T3 Code takes no prompt by link", async () => {
  const hosted = await hostedLaunchpad(false, "0.1.2");
  try {
    const { base, valid } = hosted;
    const refused = await fetch(
      `${base}/.lazurio/prompts/new-module?org=example-org`,
      { headers: valid },
    );
    expect([refused.status, await refused.json()]).toEqual([
      404,
      { error: "not-found" },
    ]);
    const handoff = await fetch(`${base}/api/chat/prompt-handoff`, {
      headers: valid,
    });
    expect(await handoff.json()).toEqual({
      kind: "chat-prompt-handoff",
      accepted: false,
    });
  } finally {
    await hosted.close();
  }
}, 30_000);

test("locally: the prompt only with the token; a workstation's Chat takes none by link", async () => {
  await folderFixture(async (folder) => {
    const bin = await mkdtemp(join(tmpdir(), "launchpad-prompts-bin-"));
    for (const tool of ["gh", "t3"])
      await writeFile(join(bin, tool), "#!/bin/sh\nexit 1\n", {
        mode: 0o755,
      });
    const calls: string[][] = [];
    const app = await startLaunchpad(
      folder,
      undefined,
      undefined,
      undefined,
      {},
      {
        path: bin,
        home: bin,
        platform: process.platform,
        run: async (command) => {
          calls.push([...command.slice(1)]);
          return {
            exitCode: 0,
            stdout:
              command[1] === "api"
                ? '{"state":"active","role":"admin"}'
                : "t3 v0.1.2-lazurio.3\n",
            stderr: "",
          };
        },
      },
    );
    const session = new URL(app.url);
    const token = session.hash.slice(1);
    try {
      const path = new URL("/.lazurio/prompts/new-module?org=alpha", session);
      expect((await fetch(path)).status).toBe(403);
      const answer = await fetch(path, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({
        schema: "lazurio.prompt.v1",
        id: "new-module",
        cwd: folder,
      });
      const handoff = await fetch(
        new URL("/api/chat/prompt-handoff", session),
        { headers: { Authorization: `Bearer ${token}` } },
      );
      expect(await handoff.json()).toEqual({
        kind: "chat-prompt-handoff",
        accepted: false,
      });
      // No Chat origin here: its t3 is never asked.
      expect(calls).toEqual([["api", "user/memberships/orgs/alpha"]]);
    } finally {
      await app.close();
      await rm(bin, { recursive: true, force: true });
    }
  });
}, 30_000);

// A Launchpad of `preset` over a Folder whose personalspace/ holds `checkout`
// (a directory and the repository its origin names), with the content world's
// stub GitHub: hosted behind the gateway's admission, or a workstation with
// its token. Its tools are stubs that fail, so only the stub GitHub answers.
async function personalLaunchpad(
  preset: "hosted-personal" | "hosted-organization-personal" | "local",
  github: ReturnType<typeof stubGitHub>["github"],
  checkout: readonly [string, string] | null,
) {
  const active = world as World;
  const machine =
    preset === "hosted-personal"
      ? personalWithEntry(freePort())
      : preset === "hosted-organization-personal"
        ? organizationWithEntry(freePort())
        : null;
  const folder = await presetFolder(active, preset, machine);
  if (checkout !== null) {
    const [name, origin] = checkout;
    await writePersonalspaceModule(folder, name, "example", { id: "notes" });
    await checkoutWithOrigin(join(folder, "personalspace", name), origin);
  }
  const bin = join(active.root, `bin-${crypto.randomUUID()}`);
  await mkdir(bin, { recursive: true, mode: 0o700 });
  for (const tool of ["gh", "t3"])
    await writeFile(join(bin, tool), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const fetcher: AuthFetcher = async (_url, init) =>
    new Headers(init.headers).get("cookie") ===
    "__Secure-lazurio-workspace=valid"
      ? new Response("ok")
      : new Response("no", { status: 401 });
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    { fetcher },
    {
      path: bin,
      home: bin,
      platform: process.platform,
      run: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
    },
    {},
    undefined,
    undefined,
    undefined,
    contentHost(active, github),
  );
  closing = () => app.close();
  const entry = machine?.entry;
  if (entry === undefined) {
    const session = new URL(app.url);
    const headers = { Authorization: `Bearer ${session.hash.slice(1)}` };
    return {
      folder,
      settled: () => app.settled(),
      get: (path: string, authorized = true) =>
        fetch(new URL(path, session), authorized ? { headers } : {}),
    };
  }
  const host = new URL(entry.externalOrigin).host;
  return {
    folder,
    settled: () => app.settled(),
    get: (path: string, authorized = true) =>
      fetch(`http://127.0.0.1:${entry.listenPort}${path}`, {
        headers: authorized
          ? { host, cookie: "__Secure-lazurio-workspace=valid" }
          : { host },
      }),
  };
}

const ownPersonalspace = {
  "example/example_GEN3": {
    owner: { login: "example", databaseId: 12345, kind: "User" as const },
  },
};
const personalPrompt = "/.lazurio/prompts/new-personal-module";

test("hosted personal: new-personal-module for the Personalspace's holder by its own login, in the Folder's root; the same 404 for anyone and anything else", async () => {
  world = await createWorld();
  const own = stubGitHub(world, { repositories: ownPersonalspace });
  const held = await personalLaunchpad("hosted-personal", own.github, [
    "example_GEN3",
    "example/example_GEN3",
  ]);
  // Behind the gateway's admission, before anything is asked. The start
  // decides whose Personalspace this is in the background (issue #413):
  // what the request asks is what it adds after that.
  await held.settled();
  const asked = own.calls.length;
  expect((await held.get(`${personalPrompt}?org=example`, false)).status).toBe(
    401,
  );
  expect(own.calls.slice(asked)).toEqual([]);
  for (const login of ["example", "Example"]) {
    const answer = await held.get(`${personalPrompt}?org=${login}`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.json()).toEqual({
      schema: "lazurio.prompt.v1",
      id: "new-personal-module",
      text: newPersonalModulePrompt("example", en),
      cwd: held.folder,
    });
  }
  for (const other of [
    `${personalPrompt}?org=someone`,
    `${personalPrompt}?org=a%2Fb`,
    personalPrompt,
    `${personalPrompt}?org=example&text=hello`,
    `${personalPrompt}?org=example&org=example`,
  ]) {
    const refused = await held.get(other);
    expect([other, refused.status, await refused.json()]).toEqual([
      other,
      404,
      { error: "not-found" },
    ]);
  }
  await closeLaunchpad();

  // Not held: another account signed in (not the handover's Owner), the
  // account's checkout of another's Personalspace, a public one, gh
  // signed out, no Personalspace here. Each the same 404.
  const cases: readonly [
    string,
    Parameters<typeof stubGitHub>[1],
    readonly [string, string] | null,
  ][] = [
    [
      "identity mismatch",
      {
        viewer: {
          kind: "signed-in",
          viewer: { login: "someone", databaseId: 999 },
        },
        repositories: {
          "someone/someone_GEN3": {
            owner: { login: "someone", databaseId: 999, kind: "User" },
          },
        },
      },
      ["someone_GEN3", "someone/someone_GEN3"],
    ],
    [
      "foreign",
      { repositories: ownPersonalspace },
      ["stranger_GEN3", "stranger/stranger_GEN3"],
    ],
    [
      "public",
      {
        repositories: {
          "example/example_GEN3": {
            ...ownPersonalspace["example/example_GEN3"],
            private: false,
          },
        },
      },
      ["example_GEN3", "example/example_GEN3"],
    ],
    [
      "signed out",
      { viewer: { kind: "signed-out" } },
      ["example_GEN3", "example/example_GEN3"],
    ],
    ["absent", { repositories: ownPersonalspace }, null],
  ];
  for (const [name, options, checkout] of cases) {
    const stub = stubGitHub(world, options);
    const app = await personalLaunchpad(
      "hosted-personal",
      stub.github,
      checkout,
    );
    for (const login of ["example", "someone"]) {
      const refused = await app.get(`${personalPrompt}?org=${login}`);
      expect([name, login, refused.status, await refused.json()]).toEqual([
        name,
        login,
        404,
        { error: "not-found" },
      ]);
    }
    await closeLaunchpad();
  }
}, 90_000);

test("a workstation: new-personal-module for the holder only with the token; an Organization Environment never serves it", async () => {
  world = await createWorld();
  const own = stubGitHub(world, { repositories: ownPersonalspace });
  const local = await personalLaunchpad("local", own.github, [
    "example_GEN3",
    "example/example_GEN3",
  ]);
  expect((await local.get(`${personalPrompt}?org=example`, false)).status).toBe(
    403,
  );
  const answer = await local.get(`${personalPrompt}?org=example`);
  expect(answer.status).toBe(200);
  expect(await answer.json()).toEqual({
    schema: "lazurio.prompt.v1",
    id: "new-personal-module",
    text: newPersonalModulePrompt("example", en),
    cwd: local.folder,
  });
  await closeLaunchpad();
  // A work Environment has no Personalspace: a stray personalspace/ is
  // never read, and nothing is asked.
  const asked = stubGitHub(world, { repositories: ownPersonalspace });
  const work = await personalLaunchpad(
    "hosted-organization-personal",
    asked.github,
    ["example_GEN3", "example/example_GEN3"],
  );
  const refused = await work.get(`${personalPrompt}?org=example`);
  expect([refused.status, await refused.json()]).toEqual([
    404,
    { error: "not-found" },
  ]);
  // Neither the request nor the start's own background reads.
  await work.settled();
  expect(asked.calls.filter((call) => call.kind !== "membership")).toEqual([]);
}, 60_000);
