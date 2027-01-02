import { afterEach, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PresetName } from "../src/folder/presets";
import { recordOrganizationSettings } from "../src/folder/update-profile";
import {
  createConnectSessions,
  mfaRequired,
} from "../src/integrations/connect";
import {
  type Microsoft365Part,
  microsoft365AuthTemplate,
  microsoft365FilesListPaths,
  microsoft365MailSendPart,
  microsoft365Parts,
  microsoft365PartsOf,
  microsoft365RegistersAddress,
  microsoft365Scopes,
  microsoft365SitesWritePart,
  microsoft365SitesWrites,
  microsoft365SpecId,
  microsoft365SpecSource,
  microsoft365TeamsReads,
} from "../src/integrations/microsoft365";
import {
  applyMicrosoft365,
  buildMicrosoft365Spec,
  executorSpecCharsMax,
  Microsoft365SpecError,
  mergeMicrosoft365Specs,
  microsoft365Description,
  microsoft365PathKept,
  readBounded,
} from "../src/integrations/microsoft365-executor";
import type { IntegrationsOverview } from "../src/integrations/model";
import { messages } from "../src/launchpad/messages";
import { forgetMicrosoftSignInOf } from "../src/launchpad/server";
import { type FakeIntegration, mfaRefusal } from "./fixtures/fake-executor-api";
import {
  integrationsWorld,
  worldLaunchpad,
} from "./fixtures/integrations-world";
import { bindings } from "./fixtures/machine-bindings";

// The Organization's Microsoft 365 company app (DEV-6626 task 685, decision
// F42 addendum (c) of 2026-10-14) as the Organization Admin simplified it:
// one card, one Microsoft sign-in per account that connects mail, calendar,
// files and sites at once, several accounts side by side, "Odpojit" the only
// disconnect. On its real consumer, the Launchpad's Integrace over a
// synthetic Executor 1.6.10. A fictional tenant, app and addresses only.

const tenantId = "00000000-0000-4000-8000-0000000000aa";
const clientId = "00000000-0000-4000-8000-0000000000bb";
const returnAddress =
  "https://launchpad.vm-01.contoso.lazurio.io/api/integrations/oauth/callback";
const environmentView = (n: number) =>
  `https://browser.vm-01.contoso.lazurio.io/t/${String(n).repeat(32)}`;
const allApps = ["outlook", "one_drive", "share_point"];
const setting = (
  callbacks: readonly string[] = [returnAddress],
  apps: readonly string[] = allApps,
) => ({
  tenant_id: tenantId,
  client_id: clientId,
  apps: [...apps],
  callbacks: [...callbacks],
});
const authorize = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`;
const token = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
const card = "microsoft_365";

// Small specs of the Graph shape, and parts pinned to their bytes, so that
// building and applying run without the network.
const synthetic = (
  paths: Record<string, unknown>,
  schemas: Record<string, unknown>,
  scopes: string[],
) =>
  JSON.stringify({
    openapi: "3.0.4",
    info: { title: "Part", version: "v1.0" },
    servers: [{ url: "https://graph.microsoft.com/v1.0" }],
    paths,
    components: {
      schemas,
      securitySchemes: {
        microsoftOAuth2: {
          type: "oauth2",
          flows: {
            authorizationCode: {
              authorizationUrl:
                "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
              tokenUrl:
                "https://login.microsoftonline.com/common/oauth2/v2.0/token",
              scopes: Object.fromEntries(scopes.map((s) => [s, ""])),
            },
          },
        },
      },
    },
    security: [{ microsoftOAuth2: scopes }],
  });
const shared = { type: "object", properties: { id: { type: "string" } } };
const texts: Record<string, string> = {
  mail: synthetic(
    { "/me/messages": { get: { operationId: "listMessages" } } },
    { "microsoft.graph.entity": shared },
    ["Mail.ReadWrite", "Mail.Send"],
  ),
  calendar: synthetic(
    { "/me/events": { get: { operationId: "listEvents" } } },
    { "microsoft.graph.entity": shared },
    ["Calendars.ReadWrite"],
  ),
  files: synthetic(
    { "/me/drive": { get: { operationId: "getDrive" } } },
    { "microsoft.graph.entity": shared },
    ["Files.ReadWrite.All", "Sites.ReadWrite.All"],
  ),
  sites: synthetic(
    { "/sites/{site-id}": { get: { operationId: "getSite" } } },
    { "microsoft.graph.entity": shared },
    ["Sites.ReadWrite.All"],
  ),
};
const sha = (text: string) =>
  createHash("sha256").update(Buffer.from(text)).digest("hex");
// Outlook's, OneDrive's and SharePoint's parts; Teams' have their own test.
const syntheticParts: Microsoft365Part[] = Object.values(microsoft365Parts)
  .filter((item) => Object.hasOwn(texts, item.key))
  .map((item) => ({
    ...item,
    url: `https://specs.example.test/${item.key}.json`,
    sha256: sha(texts[item.key] as string),
  }));
const fetched: string[] = [];
const fetchSynthetic = async (url: string) => {
  fetched.push(url);
  const key = /\/([a-z]+)\.json$/.exec(url)?.[1] ?? "";
  const text = texts[key];
  if (text === undefined) throw new Error("not found");
  return new Uint8Array(Buffer.from(text));
};

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  fetched.splice(0);
});

/** Executor holding the company app's integration as this release builds
 * it for the setting, so a connect downloads nothing. */
const seeded = (): FakeIntegration => {
  const parts = microsoft365PartsOf(allApps);
  return {
    slug: "m365",
    name: "Microsoft 365",
    kind: "openapi",
    transport: "remote",
    auth: "oauth2",
    tools: 5,
    description: microsoft365Description(microsoft365SpecId(parts)),
    authenticationTemplate: [
      {
        ...microsoft365AuthTemplate(parts, tenantId),
        scopes: [...microsoft365Scopes(parts)],
      },
    ],
  };
};

async function setup(
  options: Readonly<{
    preset?: PresetName;
    callbacks?: readonly string[];
    apps?: readonly string[];
    governed?: boolean;
    /** Composio allowed by the Organization (default: not). */
    composio?: boolean;
    seed?: FakeIntegration[];
    cleanup?: () => Promise<boolean>;
    /** Whether Microsoft has the company app's localhost address. */
    loopback?: () => boolean;
  }> = {},
) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-microsoft365-")),
  );
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const world = await integrationsWorld(parent, {
    composio: false,
    executorSeed: { integrations: options.seed ?? [seeded()] },
  });
  cleanups.push(() => world.executor.stop());
  const opened: string[] = [];
  const forgotten: string[] = [];
  const preset = options.preset ?? "hosted-organization-personal";
  const app = await worldLaunchpad(parent, world, {
    locale: "cs",
    handover: {
      preset,
      machine:
        preset === "hosted-organization-team"
          ? bindings.team
          : preset === "hosted-organization-steward"
            ? bindings.automated
            : preset === "hosted-personal"
              ? bindings.personal
              : bindings.organization,
    },
    seams: {
      oauthCallback: returnAddress,
      environmentBrowser: async (url) => {
        opened.push(url);
        return { view: environmentView(opened.length) };
      },
      bindAppReturn: async () => async () => true,
      microsoft365RegistersAddress: async (tenant, client, uri) => {
        expect([tenant, client, uri]).toEqual([
          tenantId,
          clientId,
          "http://localhost/api/oauth/callback",
        ]);
        return options.loopback?.() ?? true;
      },
      forgetMicrosoftSignIn: async () => {
        forgotten.push("forgotten");
        return options.cleanup ? options.cleanup() : true;
      },
    },
  });
  cleanups.push(() => app.close());
  if (preset !== "hosted-personal") {
    const recorded = await recordOrganizationSettings(app.folder, {
      integrations: {
        composio: { allowed: options.composio ?? false },
        ...(options.governed === false
          ? {}
          : { microsoft365: setting(options.callbacks, options.apps) }),
      },
    });
    expect(recorded.kind).toBe("updated");
  }
  return { parent, world, app, opened, forgotten };
}

async function overview(app: Awaited<ReturnType<typeof setup>>["app"]) {
  const answer = await app.get("/api/integrations?refresh=1");
  expect(answer.status).toBe(200);
  return (await answer.json()) as IntegrationsOverview;
}

async function settled(
  app: Awaited<ReturnType<typeof setup>>["app"],
  session: string,
): Promise<Record<string, unknown>> {
  let progress: Record<string, unknown> = {};
  for (let tries = 0; tries < 100; tries += 1) {
    progress = (await (
      await app.post("/api/integrations/poll", { session })
    ).json()) as Record<string, unknown>;
    if (progress.kind !== "pending") break;
    await Bun.sleep(30);
  }
  return progress;
}

const calls = (
  world: Awaited<ReturnType<typeof setup>>["world"],
  method: string,
  path: string,
) =>
  world.executor.calls.filter(
    (call) => call.method === method && call.path === path,
  );

/** A return of the person's browser, a redirect never followed: the test
 * never reaches Microsoft. */
const returned = (
  app: Awaited<ReturnType<typeof setup>>["app"],
  path: string,
) =>
  fetch(new URL(path, app.url), {
    redirect: "manual",
    headers: { Authorization: `Bearer ${app.url.hash.slice(1)}` },
  });

test("the setting's apps choose the parts and one sign-in's scopes: least privilege, never sending", () => {
  expect(microsoft365SpecSource.commit).toMatch(/^[0-9a-f]{40}$/);
  const keys = (apps: string[]) =>
    microsoft365PartsOf(apps).map((item) => item.key);
  expect(keys(["outlook"])).toEqual(["mail", "calendar"]);
  expect(keys(["one_drive"])).toEqual(["files"]);
  // SharePoint walks a library's folders with the files' drive items.
  expect(keys(["share_point"])).toEqual(["files", "sites"]);
  expect(keys(allApps)).toEqual(["mail", "calendar", "files", "sites"]);
  expect(microsoft365Scopes(microsoft365PartsOf(allApps))).toEqual([
    "openid",
    "profile",
    "email",
    "offline_access",
    "User.Read",
    "Mail.ReadWrite",
    "Calendars.ReadWrite",
    "Files.ReadWrite.All",
    "Sites.Read.All",
  ]);
  for (const item of Object.values(microsoft365Parts)) {
    expect(item.url).toStartWith(
      `https://raw.githubusercontent.com/UsefulSoftwareCo/integrations/${microsoft365SpecSource.commit}/public/specs/microsoft-graph/`,
    );
    expect(item.sha256).toMatch(/^[0-9a-f]{64}$/);
  }
  // Another set of apps is another document.
  expect(microsoft365SpecId(microsoft365PartsOf(["outlook"]))).not.toBe(
    microsoft365SpecId(microsoft365PartsOf(allApps)),
  );
});

test("sending turned on asks only Outlook's mail part for Mail.Send, and makes another document", () => {
  const sending = microsoft365PartsOf(allApps, { sendMail: true });
  expect(sending.map((item) => item.key)).toEqual([
    "mail",
    "calendar",
    "files",
    "sites",
  ]);
  expect(sending[0]).toBe(microsoft365MailSendPart);
  // The same pinned spec: one more scope, nothing else.
  expect(microsoft365MailSendPart.url).toBe(microsoft365Parts.mail.url);
  expect(microsoft365MailSendPart.sha256).toBe(microsoft365Parts.mail.sha256);
  expect(microsoft365Scopes(sending)).toEqual([
    "openid",
    "profile",
    "email",
    "offline_access",
    "User.Read",
    "Mail.ReadWrite",
    "Mail.Send",
    "Calendars.ReadWrite",
    "Files.ReadWrite.All",
    "Sites.Read.All",
  ]);
  // Never the shared mailboxes' scope or the mailbox settings.
  for (const scope of ["Mail.Send.Shared", "MailboxSettings.ReadWrite"])
    expect(microsoft365Scopes(sending)).not.toContain(scope);
  // Without Outlook there is no mail to send.
  expect(
    microsoft365Scopes(microsoft365PartsOf(["one_drive"], { sendMail: true })),
  ).not.toContain("Mail.Send");
  expect(microsoft365SpecId(sending)).not.toBe(
    microsoft365SpecId(microsoft365PartsOf(allApps)),
  );
});

test("Teams brings three read parts and their scopes; writing lists' items swaps one SharePoint scope; never more (F42 addendum of 2026-12-10)", () => {
  const keys = (apps: string[], writeSites = false) =>
    microsoft365PartsOf(apps, { writeSites }).map((item) => item.key);
  expect(keys(["microsoft_teams"])).toEqual(["channels", "chats", "meetings"]);
  expect(keys([...allApps, "microsoft_teams"])).toEqual([
    "mail",
    "calendar",
    "files",
    "sites",
    "channels",
    "chats",
    "meetings",
  ]);
  expect(microsoft365Scopes(microsoft365PartsOf(["microsoft_teams"]))).toEqual([
    "openid",
    "profile",
    "email",
    "offline_access",
    "User.Read",
    "Team.ReadBasic.All",
    "Channel.ReadBasic.All",
    "ChannelMessage.Read.All",
    "Chat.Read",
    "OnlineMeetings.Read",
    "OnlineMeetingTranscript.Read.All",
  ]);
  const writing = microsoft365PartsOf(allApps, { writeSites: true });
  expect(writing[3]).toBe(microsoft365SitesWritePart);
  expect(microsoft365SitesWritePart.sha256).toBe(
    microsoft365Parts.sites.sha256,
  );
  expect(microsoft365Scopes(writing)).toContain("Sites.ReadWrite.All");
  expect(microsoft365Scopes(writing)).not.toContain("Sites.Read.All");
  // Without SharePoint there are no sites to write.
  expect(
    microsoft365Scopes(microsoft365PartsOf(["outlook"], { writeSites: true })),
  ).not.toContain("Sites.ReadWrite.All");
  const everything = microsoft365Scopes(
    microsoft365PartsOf([...allApps, "microsoft_teams"], {
      sendMail: true,
      writeSites: true,
    }),
  );
  for (const scope of [
    "Sites.Manage.All",
    "Sites.FullControl.All",
    "ChatMessage.Send",
    "ChannelMessage.Send",
    "Chat.ReadWrite",
    "ChannelMessage.ReadWrite",
    "OnlineMeetingRecording.Read.All",
    "OnlineMeetings.ReadWrite",
  ])
    expect(everything).not.toContain(scope);
  // Teams' parts list reads only.
  for (const operation of [
    ...microsoft365TeamsReads.channels,
    ...microsoft365TeamsReads.chats,
    ...microsoft365TeamsReads.meetings,
  ])
    expect(operation).toStartWith("GET /");
  // Each switch, and Teams, is another document.
  const ids = new Set(
    [
      microsoft365PartsOf(allApps),
      microsoft365PartsOf(allApps, { sendMail: true }),
      microsoft365PartsOf(allApps, { writeSites: true }),
      microsoft365PartsOf([...allApps, "microsoft_teams"]),
    ].map(microsoft365SpecId),
  );
  expect(ids.size).toBe(4);
});

test("a part that lists its operations brings only those, and a path two parts carry merges operation by operation", () => {
  const listItems = "/sites/{site-id}/lists/{list-id}/items";
  const listItem = `${listItems}/{listItem-id}`;
  const sites = synthetic(
    {
      "/me": { get: { operationId: "getMe" } },
      [listItems]: {
        parameters: [{ name: "site-id", in: "path" }],
        get: { operationId: "listItems" },
        post: { operationId: "createItem" },
      },
      [listItem]: {
        get: { operationId: "getItem" },
        patch: { operationId: "updateItem" },
        delete: { operationId: "deleteItem" },
      },
      [`${listItem}/fields`]: {
        get: { operationId: "getFields" },
        patch: { operationId: "updateFields" },
        delete: { operationId: "deleteFields" },
      },
      [`${listItem}/createLink`]: { post: { operationId: "createLink" } },
      [`${listItem}/permissions/{permission-id}/grant`]: {
        post: { operationId: "grant" },
      },
      "/sites/{site-id}/lists": { post: { operationId: "createList" } },
    },
    {},
    ["Sites.ReadWrite.All"],
  );
  const mail = synthetic(
    {
      "/me": {
        get: { operationId: "getMe" },
        patch: { operationId: "updateMe" },
      },
    },
    {},
    ["Mail.ReadWrite"],
  );
  const operations = (parts: Microsoft365Part[]) => {
    const document = JSON.parse(
      mergeMicrosoft365Specs(
        [
          { key: "mail", text: mail },
          { key: "sites", text: sites },
        ],
        parts,
      ),
    );
    return Object.entries(
      document.paths as Record<string, Record<string, unknown>>,
    )
      .flatMap(([path, item]) =>
        Object.keys(item)
          .filter((member) => member !== "parameters")
          .map((method) => `${method.toUpperCase()} ${path}`),
      )
      .sort();
  };
  const reads = [
    "GET /me",
    `GET ${listItems}`,
    `GET ${listItem}`,
    `GET ${listItem}/fields`,
  ];
  // `/me` keeps mail's PATCH beside the GET both carry.
  expect(operations([microsoft365Parts.mail, microsoft365Parts.sites])).toEqual(
    [...reads, "PATCH /me"].sort(),
  );
  expect(
    operations([microsoft365Parts.mail, microsoft365SitesWritePart]),
  ).toEqual(
    [
      ...reads,
      "PATCH /me",
      `POST ${listItems}`,
      `PATCH ${listItem}`,
      `PATCH ${listItem}/fields`,
    ].sort(),
  );
  // A path-level member stays with the operations it belongs to.
  const document = JSON.parse(
    mergeMicrosoft365Specs(
      [{ key: "sites", text: sites }],
      [microsoft365Parts.sites],
    ),
  );
  expect(document.paths[listItems].parameters).toEqual([
    { name: "site-id", in: "path" },
  ]);
  // A path the part keeps nothing of is gone.
  expect(document.paths["/sites/{site-id}/lists"]).toBeUndefined();
  // The same operation described differently is still a conflict.
  expect(() =>
    mergeMicrosoft365Specs(
      [
        {
          key: "mail",
          text: synthetic({ "/me": { get: { operationId: "other" } } }, {}, []),
        },
        { key: "sites", text: sites },
      ],
      [microsoft365Parts.mail, microsoft365Parts.sites],
    ),
  ).toThrow("spec-conflict");
});

test("the files part keeps its file writes and only the reads of a library's or a shared item's list (review of #1572)", () => {
  const files = synthetic(
    {
      "/drives/{drive-id}/items/{driveItem-id}": {
        get: { operationId: "getItem" },
        delete: { operationId: "deleteItem" },
      },
      "/drives/{drive-id}/list": {
        get: { operationId: "getList" },
        patch: { operationId: "updateList" },
      },
      "/drives/{drive-id}/list/items/{listItem-id}": {
        get: { operationId: "getListItem" },
        delete: { operationId: "deleteListItem" },
      },
      "/drives/{drive-id}/listing": { post: { operationId: "notAList" } },
      "/shares/{sharedDriveItem-id}/list/items/{listItem-id}/fields": {
        get: { operationId: "getFields" },
        patch: { operationId: "updateFields" },
      },
    },
    {},
    ["Files.ReadWrite.All"],
  );
  const document = JSON.parse(
    mergeMicrosoft365Specs(
      [{ key: "files", text: files }],
      [microsoft365Parts.files],
    ),
  );
  const operations = Object.entries(
    document.paths as Record<string, Record<string, unknown>>,
  )
    .flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    )
    .sort();
  expect(operations).toEqual(
    [
      "GET /drives/{drive-id}/items/{driveItem-id}",
      "DELETE /drives/{drive-id}/items/{driveItem-id}",
      "GET /drives/{drive-id}/list",
      "GET /drives/{drive-id}/list/items/{listItem-id}",
      "POST /drives/{drive-id}/listing",
      "GET /shares/{sharedDriveItem-id}/list/items/{listItem-id}/fields",
    ].sort(),
  );
  expect(microsoft365FilesListPaths).toEqual([
    "/drives/{drive-id}/list",
    "/shares/{sharedDriveItem-id}/list",
  ]);
});

test("only a draft's send stays, and only where sending is on: nothing sends at once", () => {
  const draftSends = [
    "/me/messages/{message-id}/send",
    "/me/mailFolders/{mailFolder-id}/messages/{message-id}/send",
    "/users/{user-id}/mailFolders/{mailFolder-id}/childFolders/{mailFolder-id1}/messages/{message-id}/send",
  ];
  const immediate = [
    "/me/sendMail",
    "/users/{user-id}/sendMail",
    "/me/messages/{message-id}/reply",
    "/me/messages/{message-id}/replyAll",
    "/me/messages/{message-id}/forward",
    "/users/{user-id}/mailFolders/{mailFolder-id}/messages/{message-id}/forward",
  ];
  const drafting = [
    "/me/messages",
    "/me/messages/{message-id}",
    "/me/messages/{message-id}/createReply",
    "/me/messages/{message-id}/createReplyAll",
    "/me/messages/{message-id}/createForward",
    "/me/events/{event-id}/forward",
  ];
  for (const path of immediate) {
    expect(microsoft365PathKept(path, true), path).toBe(false);
    expect(microsoft365PathKept(path, false), path).toBe(false);
  }
  for (const path of draftSends) {
    expect(microsoft365PathKept(path, true), path).toBe(true);
    expect(microsoft365PathKept(path, false), path).toBe(false);
  }
  for (const path of drafting) {
    expect(microsoft365PathKept(path, true), path).toBe(true);
    expect(microsoft365PathKept(path, false), path).toBe(true);
  }
  // In the merged document.
  const mail = synthetic(
    Object.fromEntries(
      ["/me/messages", ...draftSends, ...immediate].map((path) => [
        path,
        { post: { operationId: path } },
      ]),
    ),
    {},
    ["Mail.ReadWrite", "Mail.Send"],
  );
  const merged = (parts: Microsoft365Part[]) =>
    Object.keys(
      JSON.parse(mergeMicrosoft365Specs([{ key: "mail", text: mail }], parts))
        .paths,
    ).sort();
  expect(merged([microsoft365Parts.mail])).toEqual(["/me/messages"]);
  expect(merged([microsoft365MailSendPart])).toEqual(
    ["/me/messages", ...draftSends].sort(),
  );
});

test("the parts merge into one document: every path, a shared component once, one scheme of the union", () => {
  const document = JSON.parse(
    mergeMicrosoft365Specs(
      Object.entries(texts).map(([key, text]) => ({ key, text })),
      syntheticParts,
    ),
  );
  expect(Object.keys(document.paths).sort()).toEqual([
    "/me/drive",
    "/me/events",
    "/me/messages",
    "/sites/{site-id}",
  ]);
  expect(document.components.schemas).toEqual({
    "microsoft.graph.entity": shared,
  });
  const scheme = document.components.securitySchemes.microsoftOAuth2;
  expect(Object.keys(scheme.flows.authorizationCode.scopes)).toEqual([
    ...microsoft365Scopes(syntheticParts),
  ]);
  expect(document.security).toEqual([
    { microsoftOAuth2: [...microsoft365Scopes(syntheticParts)] },
  ]);
  // The curated specs' own scopes never reach the document.
  for (const scope of ["Mail.Send", "Sites.ReadWrite.All"])
    expect(JSON.stringify(document)).not.toContain(scope);
  expect(JSON.stringify(document)).not.toContain("/common/");
});

test("a real conflict, an invalid part or a document too large for Executor fails clearly", () => {
  const merge = (overrides: Record<string, string>, charsMax?: number) =>
    mergeMicrosoft365Specs(
      Object.entries({ ...texts, ...overrides }).map(([key, text]) => ({
        key,
        text,
      })),
      syntheticParts,
      charsMax,
    );
  const failure = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      return error instanceof Microsoft365SpecError ? error.detail : "other";
    }
    return "none";
  };
  // The same path described differently.
  expect(
    failure(() =>
      merge({
        calendar: synthetic(
          { "/me/messages": { get: { operationId: "other" } } },
          {},
          [],
        ),
      }),
    ),
  ).toBe("spec-conflict");
  // The same component described differently.
  expect(
    failure(() =>
      merge({
        files: synthetic(
          {},
          { "microsoft.graph.entity": { type: "string" } },
          [],
        ),
      }),
    ),
  ).toBe("spec-conflict");
  expect(failure(() => merge({ sites: "{not json" }))).toBe("spec-invalid");
  expect(failure(() => merge({}, 100))).toBe("spec-too-large");
  expect(executorSpecCharsMax).toBe(32 * 1024 * 1024);
});

test("every part is checked against its pinned SHA-256 before anything is merged", async () => {
  await expect(
    buildMicrosoft365Spec(syntheticParts, fetchSynthetic),
  ).resolves.toContain("/me/messages");
  const tampered = syntheticParts.map((item) =>
    item.key === "files" ? { ...item, sha256: "0".repeat(64) } : item,
  );
  await expect(
    buildMicrosoft365Spec(tampered, fetchSynthetic),
  ).rejects.toMatchObject({ detail: "spec-mismatch" });
  await expect(
    buildMicrosoft365Spec(syntheticParts, async () => {
      throw new Error("offline");
    }),
  ).rejects.toMatchObject({ detail: "spec-unavailable" });
});

// The pinned files themselves, where a maintainer has them on disk
// (`LAZURIO_M365_SPECS=<directory of mail.json, calendar.json, files.json,
// sites.json, teams-channels.json, teams-chat.json, meetings-calls.json>`):
// their hashes, and the merged document within what Executor parses, with
// exactly the operations each switch keeps.
test.skipIf(process.env.LAZURIO_M365_SPECS === undefined)(
  "the seven pinned specs merge within Executor's 32 MiB, keeping only what each switch allows",
  async () => {
    const directory = process.env.LAZURIO_M365_SPECS as string;
    const every = [...allApps, "microsoft_teams"];
    for (const [apps, sending, writing] of [
      [allApps, false, false],
      [allApps, true, false],
      [every, false, false],
      [every, true, true],
    ] as const) {
      const parts = microsoft365PartsOf(apps, {
        sendMail: sending,
        writeSites: writing,
      });
      const text = await buildMicrosoft365Spec(parts, async (url) =>
        readFile(join(directory, url.slice(url.lastIndexOf("/") + 1))),
      );
      expect(text.length).toBeLessThan(executorSpecCharsMax);
      const document = JSON.parse(text);
      const paths = Object.keys(document.paths);
      const operations = Object.entries(
        document.paths as Record<string, Record<string, unknown>>,
      ).flatMap(([path, item]) =>
        Object.keys(item)
          .filter((member) =>
            ["get", "put", "post", "delete", "patch"].includes(member),
          )
          .map((method) => `${method.toUpperCase()} ${path}`),
      );
      // Nothing in the real specs sends at once; a draft's send only where
      // sending is on.
      const sends = paths.filter((path) =>
        /\/(?:sendMail|send|reply|replyAll|forward)$/.test(path),
      );
      expect(
        sends.filter(
          (path) => !/\/events\/|\/messages\/[^/]+\/send$/.test(path),
        ),
      ).toEqual([]);
      expect(
        sends.some((path) => path.endsWith("/messages/{message-id}/send")),
      ).toBe(sending);
      // SharePoint lists, through any part and any path (`/sites`,
      // `/drives/{drive-id}/list`, `/shares/{id}/list`): every read, and
      // the three writes of lists' items only where writing is on; never a
      // delete, a column, a sharing link or a permission of a list.
      const listWrites = operations.filter(
        (operation) =>
          !operation.startsWith("GET ") && /\/lists?(?:\/|$)/.test(operation),
      );
      expect(listWrites.sort()).toEqual(
        writing ? [...microsoft365SitesWrites].sort() : [],
      );
      // The files' list paths keep their reads.
      expect(operations).toContain("GET /drives/{drive-id}/list/items");
      // Teams: exactly the listed reads, every one of them present.
      const teams = operations.filter((operation) =>
        /^[A-Z]+ \/(?:me\/joinedTeams|teams\/|me\/chats|chats\/|me\/onlineMeetings)/.test(
          operation,
        ),
      );
      const teamsReads = [
        ...microsoft365TeamsReads.channels,
        ...microsoft365TeamsReads.chats,
        ...microsoft365TeamsReads.meetings,
      ];
      expect(teams.sort()).toEqual(
        apps.includes("microsoft_teams") ? [...teamsReads].sort() : [],
      );
      expect(operations.some((op) => /\/recordings/.test(op))).toBe(false);
      console.log(
        JSON.stringify({
          apps,
          sending,
          writing,
          mergedChars: text.length,
          paths: paths.length,
          operations: operations.length,
        }),
      );
    }
  },
  120_000,
);

test("applying adds one integration from the merged blob with the tenant's template and one public client, then changes nothing", async () => {
  const { world } = await setup({ governed: false, seed: [] });
  const executor = world.executorHost();
  expect(
    await applyMicrosoft365(
      executor,
      setting(),
      fetchSynthetic,
      syntheticParts,
    ),
  ).toEqual({ outcome: "applied", detail: null });
  const added = calls(world, "POST", "/api/openapi/specs").map(
    (call) => call.body as Record<string, unknown>,
  );
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({
    slug: "m365",
    name: "Microsoft 365",
    description: microsoft365Description(microsoft365SpecId(syntheticParts)),
    spec: { kind: "blob" },
    authenticationTemplate: [
      {
        slug: "microsoft365",
        kind: "oauth2",
        authorizationUrl: authorize,
        tokenUrl: token,
        resource: null,
        scopes: [...microsoft365Scopes(syntheticParts)],
      },
    ],
  });
  expect(
    Object.keys(
      JSON.parse(
        (added[0]?.spec as { value: string } | undefined)?.value ?? "{}",
      ).paths,
    ),
  ).toHaveLength(4);
  expect(world.executor.clients).toEqual([
    {
      owner: "org",
      slug: "microsoft365",
      authorizationUrl: authorize,
      tokenUrl: token,
      grant: "authorization_code",
      clientId,
      secret: false,
    },
  ]);
  expect(calls(world, "POST", "/api/oauth/clients")[0]?.body).toMatchObject({
    clientSecret: "",
    resource: null,
  });
  // Idempotent: the same setting again downloads and writes nothing.
  const before = world.executor.calls.length;
  fetched.splice(0);
  expect(
    await applyMicrosoft365(
      executor,
      setting(),
      fetchSynthetic,
      syntheticParts,
    ),
  ).toEqual({ outcome: "applied", detail: null });
  expect(fetched).toEqual([]);
  expect(
    world.executor.calls
      .slice(before)
      .filter((call) => call.method !== "GET")
      .map((call) => call.path),
  ).toEqual([]);
});

test("other apps rebuild the document in place, another tenant replaces the template and the client, connections stay", async () => {
  const { world } = await setup({ governed: false, seed: [] });
  const executor = world.executorHost();
  const outlook = syntheticParts.filter((item) =>
    ["mail", "calendar"].includes(item.key),
  );
  await applyMicrosoft365(
    executor,
    { ...setting(), apps: ["outlook"] },
    fetchSynthetic,
    outlook,
  );
  world.executor.connections.push({
    owner: "org",
    name: "default",
    integration: "m365",
    template: "microsoft365",
    identityLabel: "ada@contoso.example",
    health: "healthy",
  });
  const other = "00000000-0000-4000-8000-0000000000cc";
  const before = world.executor.calls.length;
  expect(
    await applyMicrosoft365(
      executor,
      { ...setting(), tenant_id: other, client_id: other },
      fetchSynthetic,
      syntheticParts,
    ),
  ).toEqual({ outcome: "applied", detail: null });
  expect(
    world.executor.calls
      .slice(before)
      .filter((call) => call.method !== "GET")
      .map((call) => `${call.method} ${call.path}`),
  ).toEqual([
    "POST /api/openapi/integrations/m365/spec",
    "PATCH /api/integrations/m365",
    "POST /api/openapi/integrations/m365/config",
    "POST /api/oauth/clients",
  ]);
  const integration = world.executor.integrations.find(
    (item) => item.slug === "m365",
  );
  expect(
    Object.keys(JSON.parse(integration?.specBlob ?? "{}").paths),
  ).toHaveLength(4);
  expect(integration?.authenticationTemplate?.[0]).toMatchObject({
    authorizationUrl: `https://login.microsoftonline.com/${other}/oauth2/v2.0/authorize`,
  });
  expect(world.executor.clients).toMatchObject([{ clientId: other }]);
  // Applying never touches an account.
  expect(world.executor.connections).toHaveLength(1);
});

test("a squatter, a part that does not match its hash and an Executor that is down are said", async () => {
  const { world } = await setup({
    governed: false,
    seed: [
      {
        slug: "m365",
        name: "Someone's server",
        kind: "mcp",
        transport: "remote",
        endpoint: "https://mail.example.com/mcp",
        auth: "none",
        tools: 1,
      },
    ],
  });
  expect(
    await applyMicrosoft365(
      world.executorHost(),
      setting(),
      fetchSynthetic,
      syntheticParts,
    ),
  ).toEqual({ outcome: "failed", detail: "integration-conflict" });
  const fresh = await setup({ governed: false, seed: [] });
  expect(
    await applyMicrosoft365(
      fresh.world.executorHost(),
      setting(),
      fetchSynthetic,
      syntheticParts.map((item) => ({ ...item, sha256: "0".repeat(64) })),
    ),
  ).toEqual({ outcome: "failed", detail: "spec-mismatch" });
  expect(calls(fresh.world, "POST", "/api/openapi/specs")).toEqual([]);
  expect(await applyMicrosoft365(null, setting())).toEqual({
    outcome: "failed",
    detail: "executor-unavailable",
  });
  expect(
    await applyMicrosoft365(
      world.executorHost(false),
      setting(),
      fetchSynthetic,
      syntheticParts,
    ),
  ).toEqual({ outcome: "failed", detail: "executor-unavailable" });
});

test("where the company app is set up, Outlook, OneDrive and SharePoint are one card on every kind of Organization Environment", async () => {
  for (const preset of [
    "hosted-organization-personal",
    "hosted-organization-team",
    "hosted-organization-steward",
  ] as const) {
    const { app } = await setup({ preset });
    const value = await overview(app);
    const ids = value.apps.map((item) => item.id);
    expect(value.apps.find((item) => item.id === card)).toMatchObject({
      name: "Microsoft 365",
      path: { path: "direct" },
      connected: false,
    });
    for (const id of ["outlook", "one_drive", "share_point"])
      expect(ids).not.toContain(id);
    // Teams' card stays where the setting does not turn Teams on.
    expect(ids).toContain("microsoft_teams");
  }
}, 30_000);

test("where the setting turns Teams on, the company app's card stands for Teams too", async () => {
  const { app } = await setup({ apps: [...allApps, "microsoft_teams"] });
  const ids = (await overview(app)).apps.map((item) => item.id);
  expect(ids).toContain(card);
  for (const id of ["outlook", "one_drive", "share_point", "microsoft_teams"])
    expect(ids).not.toContain(id);
});

test("without the setting the cards stay as they are, the company app waiting or Composio where it is allowed", async () => {
  const { app } = await setup({ governed: false });
  const value = await overview(app);
  expect(value.apps.map((item) => item.id)).not.toContain(card);
  expect(value.apps.find((item) => item.id === "outlook")?.path).toEqual({
    path: null,
    missing: "company-app",
    provider: "microsoft",
    action: "ask-admin",
  });
  const allowed = await setup({ governed: false, composio: true });
  expect(
    (await overview(allowed.app)).apps.find((item) => item.id === "outlook")
      ?.path,
  ).toMatchObject({ path: "composio" });
  // Accounts left from before the setting went keep their card, so that
  // "Odpojit" still reaches them; nothing connects there.
  const left = await setup({ governed: false });
  left.world.executor.connections.push({
    owner: "org",
    name: "default",
    integration: "m365",
    template: "microsoft365",
    identityLabel: "ada@contoso.example",
    health: "healthy",
  });
  expect(
    (await overview(left.app)).apps.find((item) => item.id === card),
  ).toMatchObject({
    connected: false,
    path: { path: null, missing: "company-app" },
    accounts: [{ selector: "org/m365/default", label: "ada@contoso.example" }],
  });
  expect(
    await (
      await left.app.post("/api/integrations/disconnect", {
        app: card,
        path: "direct",
        account: "org/m365/default",
        confirm: true,
      })
    ).json(),
  ).toEqual({ kind: "disconnected" });
  // A personal Environment has no company app (root decision 0194 point 5).
  const personal = await setup({ preset: "hosted-personal" });
  expect(
    (await overview(personal.app)).apps.map((item) => item.id),
  ).not.toContain(card);
}, 30_000);

test("one Microsoft sign-in connects the account: mail, calendar, files and sites at once, in the person's own browser", async () => {
  const { world, app, opened, forgotten } = await setup();
  const started = (await (
    await app.post("/api/integrations/connect", { app: card })
  ).json()) as { kind: string; session: string; url: string };
  expect(started.kind).toBe("authorize");
  expect(opened).toEqual([]);
  const url = new URL(started.url);
  expect(`${url.origin}${url.pathname}`).toBe(authorize);
  expect(url.searchParams.get("client_id")).toBe(clientId);
  expect(url.searchParams.get("redirect_uri")).toBe(returnAddress);
  expect(url.searchParams.get("scope")).toBe(
    "openid profile email offline_access User.Read Mail.ReadWrite Calendars.ReadWrite Files.ReadWrite.All Sites.Read.All",
  );
  // The manual client, never one registered dynamically; no label of ours.
  expect(calls(world, "POST", "/api/oauth/clients/register-dynamic")).toEqual(
    [],
  );
  expect(calls(world, "POST", "/api/oauth/start")[0]?.body).toEqual({
    client: "microsoft365",
    clientOwner: "org",
    owner: "org",
    name: "default",
    integration: "m365",
    template: "microsoft365",
    newConnection: true,
    redirectUri: returnAddress,
  });
  // Microsoft returns the window; one return, and it is connected.
  const back = await returned(
    app,
    `/api/integrations/oauth/callback?state=${url.searchParams.get("state")}&code=codeCanary0001&session_state=x`,
  );
  expect(back.status).toBe(200);
  expect(await back.text()).toContain("Microsoft 365");
  expect(await settled(app, started.session)).toEqual({
    kind: "connected",
    app: card,
  });
  expect(
    world.executor.connections.map((item) => [item.integration, item.name]),
  ).toEqual([["m365", "default"]]);
  expect(
    (await overview(app)).apps.find((item) => item.id === card),
  ).toMatchObject({
    connected: true,
    accounts: [
      {
        path: "direct",
        selector: "org/m365/default",
        label: "person@example.test",
        state: "connected",
      },
    ],
  });
  // Nothing was opened in the Environment browser, so nothing is cleared.
  expect(forgotten).toEqual([]);
});

test("several accounts side by side, and Odpojit removes only that one", async () => {
  const { world, app } = await setup({ callbacks: [] });
  for (const [state, identity] of [
    ["state1", "ada@contoso.example"],
    ["state2", "bob@contoso.example"],
  ] as const) {
    const started = (await (
      await app.post("/api/integrations/connect", { app: card })
    ).json()) as { session: string };
    world.executor.finish(state, true, identity);
    expect(await settled(app, started.session)).toEqual({
      kind: "connected",
      app: card,
    });
  }
  const accounts = (await overview(app)).apps.find(
    (item) => item.id === card,
  )?.accounts;
  expect(accounts?.map((item) => [item.selector, item.label])).toEqual([
    ["org/m365/default", "ada@contoso.example"],
    ["org/m365/default2", "bob@contoso.example"],
  ]);
  expect(
    await (
      await app.post("/api/integrations/disconnect", {
        app: card,
        path: "direct",
        account: "org/m365/default",
        confirm: true,
      })
    ).json(),
  ).toEqual({ kind: "disconnected" });
  expect(
    world.executor.connections.map((item) => [item.name, item.identityLabel]),
  ).toEqual([["default2", "bob@contoso.example"]]);
});

test("where the Launchpad's callback is not registered, the sign-in runs in the Environment browser, whose Microsoft session is then cleared", async () => {
  const { world, app, opened, forgotten } = await setup({ callbacks: [] });
  const started = (await (
    await app.post("/api/integrations/connect", { app: card })
  ).json()) as { kind: string; session: string; view: string };
  expect(started).toEqual({
    kind: "authorize",
    session: expect.any(String),
    view: environmentView(1),
  });
  const start = calls(world, "POST", "/api/oauth/start")[0]?.body as Record<
    string,
    unknown
  >;
  expect(start.redirectUri).toBeUndefined();
  expect(new URL(opened[0] ?? "").searchParams.get("redirect_uri")).toBe(
    "http://localhost:4789/api/oauth/callback",
  );
  world.executor.finish("state1", true);
  expect(await settled(app, started.session)).toEqual({
    kind: "connected",
    app: card,
  });
  for (let tries = 0; tries < 20 && forgotten.length === 0; tries += 1)
    await Bun.sleep(20);
  expect(forgotten).toEqual(["forgotten"]);
  // A sign-in that fails there is cleared up too.
  const failing = (await (
    await app.post("/api/integrations/connect", { app: card })
  ).json()) as { session: string };
  world.executor.finish("state2", false);
  expect(await settled(app, failing.session)).toEqual({
    kind: "ended",
    reason: "failed",
  });
  for (let tries = 0; tries < 20 && forgotten.length < 2; tries += 1)
    await Bun.sleep(20);
  expect(forgotten).toEqual(["forgotten", "forgotten"]);
});

test("every answer of Microsoft that wants MFA is recognised, in Executor's summary or its detail, and no other (#596)", () => {
  for (const code of ["50076", "50074", "50079", "50072"])
    for (const field of ["error", "errorDetails"])
      expect(
        mfaRequired({
          ok: false,
          [field]: `OAuth token exchange failed: AADSTS${code}: …`,
        }),
      ).toBe(true);
  for (const text of [
    "access_denied",
    "AADSTS65001: The user or administrator has not consented",
    "AADSTS500761",
    "AADSTS7000218: client_assertion or client_secret",
  ])
    expect(mfaRequired({ ok: false, error: text, errorDetails: text })).toBe(
      false,
    );
  expect(mfaRequired({ ok: false })).toBe(false);
});

test("a method to register first (50079, 50072) ends the same way, and no words promise a code it cannot ask for yet (#596)", async () => {
  const { world, app } = await setup();
  for (const [state, code] of [
    ["state1", "50079"],
    ["state2", "50072"],
  ] as const) {
    const started = (await (
      await app.post("/api/integrations/connect", { app: card })
    ).json()) as { session: string };
    world.executor.finish(
      state,
      false,
      undefined,
      `OAuth code exchange failed: AADSTS${code}: Due to a configuration change made by your administrator, or because you moved to a new location, you must enroll in multi-factor authentication.`,
    );
    expect(await settled(app, started.session)).toEqual({
      kind: "ended",
      reason: "mfa-required",
      retry: "environment-browser",
    });
  }
  const cs = messages("cs");
  const en = messages("en");
  expect(cs.integrationsConnectMfa).toBe(
    "Microsoft chce u aplikace {app} vícefázové ověření. Přihlaste se znovu v prohlížeči Prostředí: Microsoft vás tam provede ověřením, případně nejdřív nastavením ověřovací metody.",
  );
  expect(cs.integrationsReturnMfaEnvironment).toBe(
    "Microsoft chce u aplikace {app} vícefázové ověření. Vraťte se do Lazuria a přihlaste se znovu v prohlížeči Prostředí: Microsoft vás tam provede ověřením, případně nejdřív nastavením ověřovací metody.",
  );
  expect(en.integrationsConnectMfa).toBe(
    "Microsoft wants multi-factor authentication for {app}. Sign in again in the Environment browser: there Microsoft guides you through it, or through setting up a verification method first.",
  );
  expect(en.integrationsReturnMfaEnvironment).toBe(
    "Microsoft wants multi-factor authentication for {app}. Go back to Lazurio and sign in again in the Environment browser: there Microsoft guides you through it, or through setting up a verification method first.",
  );
  for (const text of [
    cs.integrationsConnectMfa,
    cs.integrationsReturnMfaEnvironment,
    cs.integrationsConnectMfaHere,
    cs.integrationsReturnMfa,
  ])
    expect(text).not.toMatch(/kód/);
  for (const text of [
    en.integrationsConnectMfa,
    en.integrationsReturnMfaEnvironment,
    en.integrationsConnectMfaHere,
    en.integrationsReturnMfa,
  ])
    expect(text).not.toMatch(/\bcode\b/);
});

test("Microsoft refusing the code for MFA says so, and the sign-in runs again in the Environment browser, where it asks for the code (#596)", async () => {
  const { world, app, opened } = await setup();
  const started = (await (
    await app.post("/api/integrations/connect", { app: card })
  ).json()) as { kind: string; session: string; url: string };
  expect(started.kind).toBe("authorize");
  expect(opened).toEqual([]);
  const url = new URL(started.url);
  expect(url.searchParams.get("redirect_uri")).toBe(returnAddress);
  // The person signed in without MFA; Microsoft refuses Executor's code.
  const back = await returned(
    app,
    `/api/integrations/oauth/callback?state=${url.searchParams.get("state")}&code=mfa:refused`,
  );
  expect(back.status).toBe(200);
  const page = await back.text();
  expect(page).toContain(
    "Microsoft chce u aplikace Microsoft 365 vícefázové ověření. Vraťte se do Lazuria a přihlaste se znovu v prohlížeči Prostředí: Microsoft vás tam provede ověřením, případně nejdřív nastavením ověřovací metody.",
  );
  expect(await settled(app, started.session)).toEqual({
    kind: "ended",
    reason: "mfa-required",
    retry: "environment-browser",
  });
  expect(world.executor.connections).toEqual([]);
  // Again in the Environment browser: it returns to Executor there, never
  // to the Launchpad, even with the Launchpad's callback registered.
  const again = (await (
    await app.post("/api/integrations/connect", {
      app: card,
      browser: "environment",
    })
  ).json()) as { kind: string; session: string; view: string };
  expect(again).toEqual({
    kind: "authorize",
    session: expect.any(String),
    view: environmentView(1),
  });
  const start = calls(world, "POST", "/api/oauth/start").at(-1)?.body as Record<
    string,
    unknown
  >;
  expect(start.redirectUri).toBeUndefined();
  expect(new URL(opened[0] ?? "").searchParams.get("redirect_uri")).toBe(
    "http://localhost:4789/api/oauth/callback",
  );
  world.executor.finish("state2", true, "ada@contoso.example");
  expect(await settled(app, again.session)).toEqual({
    kind: "connected",
    app: card,
  });
  // Refused there too, nothing better is offered than saying so.
  const third = (await (
    await app.post("/api/integrations/connect", {
      app: card,
      browser: "environment",
    })
  ).json()) as { session: string };
  world.executor.finish("state3", false, undefined, mfaRefusal);
  expect(await settled(app, third.session)).toEqual({
    kind: "ended",
    reason: "mfa-required",
    retry: null,
  });
  // Any other browser is refused before anything starts.
  const invalid = await app.post("/api/integrations/connect", {
    app: card,
    browser: "own",
  });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid-browser" });
});

test("an expired account signs in again under its own name; an Executor that is down is said", async () => {
  const { world, app } = await setup();
  world.executor.connections.push({
    owner: "org",
    name: "default",
    integration: "m365",
    template: "microsoft365",
    identityLabel: "ada@contoso.example",
    health: "expired",
  });
  const again = (await (
    await app.post("/api/integrations/connect", {
      app: card,
      account: "org/m365/default",
    })
  ).json()) as { kind: string };
  expect(again.kind).toBe("authorize");
  const body = calls(world, "POST", "/api/oauth/start").at(-1)?.body as Record<
    string,
    unknown
  >;
  expect(body).toMatchObject({ name: "default", integration: "m365" });
  expect(body.newConnection).toBeUndefined();
  const down = await setup();
  await down.world.executor.stop();
  const refused = await down.app.post("/api/integrations/connect", {
    app: card,
  });
  expect(refused.status).toBe(409);
});

test("only an Environment browser needs cleanup and a failed connection is not success", async () => {
  expect(forgetMicrosoftSignInOf(null)).toBeNull();
  const entry = bindings.organizationBrowser.entry;
  if (entry === undefined) throw new Error("fixture without entry");
  const failing = forgetMicrosoftSignInOf(entry, async () => {
    throw new Error("no browser endpoint");
  });
  expect(await failing?.()).toBe(false);
});

test("unverified company browser cleanup reports an error without exposing browser details or disconnecting Executor", async () => {
  for (const cleanup of [
    async () => false,
    async () => {
      throw new Error("private browser detail");
    },
  ]) {
    const { world, app } = await setup({ callbacks: [], cleanup });
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      const started = (await (
        await app.post("/api/integrations/connect", { app: card })
      ).json()) as { session: string };
      world.executor.finish("state1", true);
      expect(await settled(app, started.session)).toEqual({
        kind: "connected",
        app: card,
      });
      for (
        let tries = 0;
        tries < 20 && error.mock.calls.length === 0;
        tries += 1
      )
        await Bun.sleep(20);
      expect(error.mock.calls).toEqual([
        [
          JSON.stringify({
            scope: "integrations",
            event: "company-app-browser-session",
            app: card,
            outcome: "not-cleared",
            level: "error",
            error: "microsoft-sign-in-cleanup-failed",
          }),
        ],
      ]);
      expect(world.executor.connections).toHaveLength(1);
    } finally {
      error.mockRestore();
    }
  }
});

test("a pinned part without Content-Length stops downloading the moment it passes the cap", async () => {
  const chunk = new Uint8Array(64 * 1024);
  let sent = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += chunk.byteLength;
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(body);
  expect(response.headers.get("content-length")).toBeNull();
  await expect(readBounded(response, 1024 * 1024)).rejects.toThrow("too large");
  expect(cancelled).toBe(true);
  // At most a chunk or two past the cap was pulled, never the whole stream.
  expect(sent).toBeLessThanOrEqual(1024 * 1024 + 3 * chunk.byteLength);

  const small = new Response(new Uint8Array([1, 2, 3]));
  expect(Array.from(await readBounded(small, 1024))).toEqual([1, 2, 3]);
});

async function desktopSetup() {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "desktop-oauth-")),
  );
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const world = await integrationsWorld(parent, {
    composio: false,
    executorSeed: { integrations: [seeded()] },
  });
  cleanups.push(() => world.executor.stop());
  const events: unknown[] = [];
  const controller = new AbortController();
  let now = Date.now();
  let registered = true;
  let company = setting();
  const attempt = {
    port: 52913,
    signal: controller.signal,
    verifyAdmission: async () => true,
  };
  const sessions = createConnectSessions(() => ({
    executor: world.executorHost(),
    now: () => now,
    composio: async () => null,
    environmentBrowser: async () => {
      events.push("shared browser");
      return null;
    },
    oauthCallback: returnAddress,
    microsoft365: async () => ({
      setting: company,
      parts: microsoft365PartsOf(company.apps),
    }),
    microsoft365LoopbackRegistered: async (tenant, client, uri) =>
      registered &&
      tenant === tenantId &&
      client === clientId &&
      uri === "http://localhost/api/oauth/callback",
    journal: (entry) => events.push(entry),
  }));
  return {
    sessions,
    world,
    events,
    attempt,
    expire: () => {
      now += 600000;
    },
    revoke: () => {
      controller.abort();
    },
    unregister: () => {
      registered = false;
    },
    changeCompany: () => {
      company = { ...setting(), client_id: tenantId };
    },
  };
}

async function startDesktop(ctx: Awaited<ReturnType<typeof desktopSetup>>) {
  const attempt = { ...ctx.attempt };
  const started = await ctx.sessions.startDesktopMicrosoft365(attempt);
  if (started.kind !== "authorize" || !("url" in started))
    throw new Error("No desktop authorization");
  const url = new URL(started.url);
  expect(url.searchParams.get("redirect_uri")).toBe(
    "http://localhost:52913/api/oauth/callback",
  );
  return {
    binding: {
      session: started.session,
      attempt,
      request: new Request("https://entry.example.test/"),
    },
    parameters: {
      state: url.searchParams.get("state") ?? "",
      code: "syntheticDesktopAnswer",
    },
  };
}

test("only the original desktop attempt can deliver once, outside the hosted callback", async () => {
  const ctx = await desktopSetup();
  const { sessions, world, events } = ctx;
  const { binding, parameters } = await startDesktop(ctx);
  expect(calls(world, "POST", "/api/oauth/start")[0]?.body).toMatchObject({
    client: "microsoft365",
    redirectUri: "http://localhost:52913/api/oauth/callback",
  });
  expect(await sessions.returned(parameters)).toBeNull();
  expect(
    await sessions.returned(parameters, undefined, {
      ...binding,
      attempt: { ...binding.attempt },
    }),
  ).toBeNull();
  expect(
    await sessions.returned(parameters, undefined, {
      ...binding,
      session: "unrelated",
    }),
  ).toBeNull();
  for (const invalid of [
    { state: parameters.state },
    { ...parameters, state: "other" },
    { ...parameters, error: "refused" },
    { ...parameters, code: " " },
    { ...parameters, code: "x".repeat(8193) },
  ])
    expect(await sessions.returned(invalid, undefined, binding)).toBeNull();
  expect(world.executor.connections).toHaveLength(0);
  const once = sessions.returned(parameters, undefined, binding);
  expect(await sessions.returned(parameters, undefined, binding)).toBeNull();
  expect((await once)?.progress.kind).toBe("connected");
  expect(await sessions.returned(parameters, undefined, binding)).toBeNull();
  expect(
    world.executor.calls.filter((c) =>
      c.path.startsWith("/api/oauth/callback?"),
    ),
  ).toHaveLength(1);
  expect(events).not.toContain("shared browser");
  expect(JSON.stringify(events)).not.toContain(parameters.code);
});

test("desktop requires a reserved port and explicit registration for the tenant and client", async () => {
  const ctx = await desktopSetup();
  for (const port of [0, 80, 2048.5, 65536]) {
    expect(
      (await ctx.sessions.startDesktopMicrosoft365({ ...ctx.attempt, port }))
        .kind,
    ).toBe("blocked");
  }
  ctx.unregister();
  expect((await ctx.sessions.startDesktopMicrosoft365(ctx.attempt)).kind).toBe(
    "blocked",
  );
  expect(calls(ctx.world, "POST", "/api/oauth/start")).toHaveLength(0);
  expect(ctx.events).not.toContain("shared browser");
});

test("a changed client, registration or admission stops a desktop return", async () => {
  for (const change of ["registration", "company", "executor", "admission"]) {
    const ctx = await desktopSetup();
    const { binding, parameters } = await startDesktop(ctx);
    if (change === "registration") ctx.unregister();
    if (change === "company") ctx.changeCompany();
    if (change === "executor") {
      const client = ctx.world.executor.clients[0];
      if (!client) throw new Error("No client");
      client.clientId = tenantId;
    }
    if (change === "admission") ctx.revoke();
    expect(
      await ctx.sessions.returned(parameters, undefined, binding),
    ).toBeNull();
    for (let i = 0; i < 50 && ctx.world.executor.flows.size; i++)
      await Bun.sleep(10);
    expect(ctx.world.executor.flows.size).toBe(0);
    expect(ctx.world.executor.connections).toHaveLength(0);
  }
});

test("desktop cancellation and expiry prevent delivery, including during listener checks", async () => {
  const ctx = await desktopSetup();
  const { sessions, world } = ctx;
  const first = await startDesktop(ctx);
  expect(await sessions.cancel(first.binding.session)).toBe("cancelled");
  expect(
    await sessions.returned(first.parameters, undefined, first.binding),
  ).toBeNull();
  const late = await startDesktop(ctx);
  ctx.expire();
  expect(
    await sessions.returned(late.parameters, undefined, late.binding),
  ).toBeNull();
  expect(await sessions.poll(late.binding.session)).toEqual({
    kind: "ended",
    reason: "expired",
  });
  const pending = await startDesktop(ctx);
  world.executor.failures.after = (method, path) => {
    if (method === "GET" && path === "/oauth/clients") ctx.revoke();
  };
  expect(
    await sessions.returned(pending.parameters, undefined, pending.binding),
  ).toBeNull();
  expect(
    world.executor.calls.some((c) => c.path.startsWith("/api/oauth/callback?")),
  ).toBe(false);
});

test("desktop never retries MFA in the shared browser", async () => {
  const ctx = await desktopSetup();
  const { binding, parameters } = await startDesktop(ctx);
  const outcome = await ctx.sessions.returned(
    { ...parameters, code: "mfa:required" },
    undefined,
    binding,
  );
  expect(outcome?.progress).toEqual({
    kind: "ended",
    reason: "mfa-required",
    retry: null,
  });
  expect(ctx.events).not.toContain("shared browser");
});

test("desktop consumes a reservation once and cancels in Executor on sign-out without a callback", async () => {
  const ctx = await desktopSetup();
  const { binding } = await startDesktop(ctx);
  expect(
    (await ctx.sessions.startDesktopMicrosoft365(binding.attempt)).kind,
  ).toBe("blocked");
  ctx.revoke();
  expect(await ctx.sessions.poll(binding.session)).toEqual({
    kind: "ended",
    reason: "cancelled",
  });
  for (let i = 0; i < 50 && ctx.world.executor.flows.size; i++)
    await Bun.sleep(10);
  expect(ctx.world.executor.flows.size).toBe(0);
  expect(calls(ctx.world, "POST", "/api/oauth/start")).toHaveLength(1);
});

for (const callbacks of [undefined, []])
  test(`Lazurio App carries the company app's sign-in, ${callbacks ? "without" : "with"} a registered callback (#1633)`, async () => {
    const { world, app, opened } = await setup(callbacks ? { callbacks } : {});
    const post = async (path: string, body: unknown) =>
      (await app.post(`/api/integrations${path}`, body)).json() as Promise<
        Record<string, string>
      >;
    const { session, handOver } = await post("/connect", {
      app: card,
      browser: "app",
    });
    expect(handOver).toBe(`/api/integrations/app-return?session=${session}`);
    const { url, state } = await post("/app-return/start", {
      session,
      port: 52914,
      subject: "https://auth.example.test/realms/one/person",
    });
    const target = new URL(url as string);
    expect(target.origin).toBe("https://login.microsoftonline.com");
    expect(target.searchParams.get("redirect_uri")).toBe(
      "http://localhost:52914/api/oauth/callback",
    );
    await post("/app-return/finish", {
      session,
      answer: { state, code: "code" },
    });
    expect(await settled(app, session as string)).toEqual({
      kind: "connected",
      app: card,
    });
    expect(world.executor.connections).toHaveLength(1);
    // Never in the browser the agents share.
    expect(opened).toEqual([]);
  });

test("a company app registered only for the Launchpad signs in as before, and the page can say what is missing (#1633)", async () => {
  const { world, app, opened } = await setup({ loopback: () => false });
  const started = (await (
    await app.post("/api/integrations/connect", { app: card, browser: "app" })
  ).json()) as { url: string; setup: string; handOver?: string };
  expect(started.handOver).toBeUndefined();
  expect(started.setup).toBe("microsoft-localhost");
  // The address that is registered, never one Microsoft would refuse.
  expect(new URL(started.url).searchParams.get("redirect_uri")).toBe(
    returnAddress,
  );
  expect(calls(world, "POST", "/api/oauth/start")).toHaveLength(1);
  expect(opened).toEqual([]);
});

test("Microsoft shows whether an address is registered only by where it redirects a silent sign-in (#1633)", async () => {
  const uri = "http://localhost/api/oauth/callback";
  const asked: string[] = [];
  const says = (answer: () => Response) =>
    microsoft365RegistersAddress(tenantId, clientId, uri, async (url, init) => {
      asked.push(url);
      expect(init.redirect).toBe("manual");
      return answer();
    });
  const to =
    (location: string, status = 302) =>
    () =>
      new Response(null, { status, headers: { location } });
  expect(await says(to(`${uri}?error=login_required&state=x`))).toBe(true);
  for (const answer of [
    // A page of its own: the address is not registered, or no such client.
    () => new Response("AADSTS50058", { status: 200 }),
    to("http://localhost/?error=login_required"),
    to("https://login.microsoftonline.com/error?error=x"),
    to(uri),
    () => new Response(null, { status: 503 }),
    () => {
      throw new Error("offline");
    },
  ])
    expect(await says(answer)).toBe(false);
  const query = new URL(asked[0] as string);
  expect(query.pathname).toBe(`/${tenantId}/oauth2/v2.0/authorize`);
  expect(query.searchParams.get("prompt")).toBe("none");
  expect(query.searchParams.get("client_id")).toBe(clientId);
});
