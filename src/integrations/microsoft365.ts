import { createHash } from "node:crypto";
import type { PresetName } from "../folder/presets";
import { organizationGoverns } from "../organization-settings/governance";
import type {
  Microsoft365Setting,
  OrganizationSettingsValues,
} from "../organizations/organization-settings";

export {
  microsoft365Card,
  microsoft365CardId,
  microsoft365ReplacedApps,
} from "./microsoft365-card";

// The Organization's Microsoft 365 company app (DEV-6626 task 685, decision
// F42 addendum (c) of 2026-10-14, root decision 0162 point 5), as simple as
// the Organization Admin decided it: one card "Microsoft 365", one Microsoft
// sign-in per account, several accounts side by side, "Odpojit" the only
// disconnect. In the Environment's Executor it is ONE OpenAPI integration
// (`m365`) built from Microsoft Graph's curated specs of the apps the
// Organization turns on, signed in with the app the Organization registered
// in its own tenant: a public client, no secret, PKCE only. What this
// release pins is here and nowhere else: the specs by commit and SHA-256,
// the delegated scopes of each part, the integration and its client.

/** The specs come from Executor's curated catalog (integrations.sh), whose
 * source is this public repository, pinned by commit; the Launchpad checks
 * the SHA-256 of every file it downloads. */
export const microsoft365SpecSource = Object.freeze({
  repository: "UsefulSoftwareCo/integrations",
  commit: "9b7117ce36e9b0a8ec86a51bd40fb380d861fe06",
});

const specUrl = (file: string) =>
  `https://raw.githubusercontent.com/${microsoft365SpecSource.repository}/${microsoft365SpecSource.commit}/public/specs/microsoft-graph/${file}`;

/** The scopes of the sign-in itself: the ID token (whose email names the
 * account), the refresh token and the person's own profile. */
export const microsoft365SignInScopes = Object.freeze([
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
]);

/** Which operations of a pinned spec go into the document (F42 addendum of
 * 2026-12-10): every read (`GET`) where `reads` says so, and each operation
 * of `listed`, written `METHOD path` exactly as the spec names the path.
 * Where `writes` is set, every other operation stays too, except on a path
 * at or under one of its `refused` paths. A part without operations keeps
 * every operation of its spec. */
export type Microsoft365Operations = Readonly<{
  reads: boolean;
  listed: readonly string[];
  writes?: Readonly<{ refused: readonly string[] }>;
}>;

/** One pinned Graph spec, the delegated scopes its operations need, least
 * privilege (design 4.7), and, where the spec holds more than the part may
 * do, the operations it keeps. */
export type Microsoft365Part = Readonly<{
  key: string;
  url: string;
  sha256: string;
  scopes: readonly string[];
  operations?: Microsoft365Operations;
}>;

const part = (
  key: string,
  file: string,
  sha256: string,
  scopes: readonly string[],
  operations?: Microsoft365Operations,
): Microsoft365Part =>
  Object.freeze({
    key,
    url: specUrl(file),
    sha256,
    scopes: Object.freeze([...scopes]),
    ...(operations === undefined
      ? {}
      : {
          operations: Object.freeze({
            reads: operations.reads,
            listed: Object.freeze([...operations.listed]),
            ...(operations.writes === undefined
              ? {}
              : {
                  writes: Object.freeze({
                    refused: Object.freeze([...operations.writes.refused]),
                  }),
                }),
          }),
        }),
  });

/** Whether a part's document keeps the operation `method` on `path`. */
export function microsoft365OperationKept(
  item: Microsoft365Part,
  method: string,
  path: string,
): boolean {
  const operations = item.operations;
  if (operations === undefined) return true;
  const upper = method.toUpperCase();
  if (operations.reads && upper === "GET") return true;
  if (operations.listed.includes(`${upper} ${path}`)) return true;
  return (
    upper !== "GET" &&
    operations.writes !== undefined &&
    !operations.writes.refused.some(
      (refused) => path === refused || path.startsWith(`${refused}/`),
    )
  );
}

const mailSpec = Object.freeze({
  file: "mail.json",
  sha256: "fe66b9a7ea6572077a996bc959a8617b7599369ae54f2b02f926490c4edee62a",
});

/** The scope that sends mail from the signed-in person's own mailbox. Only
 * the mail part that sends asks for it; never `Mail.Send.Shared` (shared
 * mailboxes, on behalf of others) or `MailboxSettings.ReadWrite`. */
export const microsoft365SendScope = "Mail.Send";

const sitesSpec = Object.freeze({
  file: "sites.json",
  sha256: "3f0400cd5bdee8f826d28d3d310309382f611d3af6a5dd4961be39563e116394",
});

/** The writes to the items of an existing SharePoint list where the
 * Organization turned them on (`write_sites`, F42 addendum of 2026-12-10):
 * add an item and change one, its fields included. Never deleting an item,
 * a list, a column, a page, a permission or a sharing link: those stay out
 * of the document whatever the tenant consented to. */
export const microsoft365SitesWrites = Object.freeze([
  "POST /sites/{site-id}/lists/{list-id}/items",
  "PATCH /sites/{site-id}/lists/{list-id}/items/{listItem-id}",
  "PATCH /sites/{site-id}/lists/{list-id}/items/{listItem-id}/fields",
]);

/** The paths through which the files' spec reaches a library's or a shared
 * item's SharePoint list (its items, fields, columns, content types and
 * permissions). The files part keeps their reads and none of their writes,
 * so lists are written only by the sites part's listed operations (F42
 * addendum of 2026-12-10, review of #1572). Files themselves are still
 * written through `/drives/{drive-id}/items/…` and `/me/drive/…`. */
export const microsoft365FilesListPaths = Object.freeze([
  "/drives/{drive-id}/list",
  "/shares/{sharedDriveItem-id}/list",
]);

/** What Teams brings (F42 addendum of 2026-12-10), reads only: the person's
 * teams, their channels and messages with the replies; their chats and the
 * chats' messages; a meeting found by its `joinUrl` and its transcripts.
 * Never sending, changing or deleting a message, creating a chat, a
 * meeting's recordings or anything of a team's administration. */
export const microsoft365TeamsReads = Object.freeze({
  channels: Object.freeze([
    "GET /me/joinedTeams",
    "GET /teams/{team-id}",
    "GET /teams/{team-id}/channels",
    "GET /teams/{team-id}/allChannels",
    "GET /teams/{team-id}/channels/{channel-id}",
    "GET /teams/{team-id}/channels/{channel-id}/messages",
    "GET /teams/{team-id}/channels/{channel-id}/messages/{chatMessage-id}",
    "GET /teams/{team-id}/channels/{channel-id}/messages/{chatMessage-id}/replies",
    "GET /teams/{team-id}/channels/{channel-id}/messages/{chatMessage-id}/replies/{chatMessage-id1}",
  ]),
  chats: Object.freeze([
    "GET /me/chats",
    "GET /chats/{chat-id}",
    "GET /chats/{chat-id}/messages",
    "GET /chats/{chat-id}/messages/{chatMessage-id}",
  ]),
  meetings: Object.freeze([
    "GET /me/onlineMeetings",
    "GET /me/onlineMeetings/{onlineMeeting-id}",
    "GET /me/onlineMeetings/{onlineMeeting-id}/transcripts",
    "GET /me/onlineMeetings/{onlineMeeting-id}/transcripts/{callTranscript-id}",
    "GET /me/onlineMeetings/{onlineMeeting-id}/transcripts/{callTranscript-id}/content",
  ]),
});

/** The parts. Mail is read and drafted (`Mail.ReadWrite`); it is sent only
 * where the Organization turned sending on (`send_mail`, decision F42
 * addendum (c), addendum of 2026-11-17), and then only as a draft that
 * already exists (`mergeMicrosoft365Specs`). `MailboxSettings.ReadWrite`,
 * which the curated mail spec declares, is never asked for. Sites are read
 * (`Sites.Read.All`), and their lists' items written only where the
 * Organization turned that on (`write_sites`). Teams' three parts are reads
 * of their curated specs, each operation listed. */
export const microsoft365Parts = Object.freeze({
  mail: part("mail", mailSpec.file, mailSpec.sha256, ["Mail.ReadWrite"]),
  calendar: part(
    "calendar",
    "calendar.json",
    "7d665dbb02ce07b8a2fd1e13880f2538e807e078a613fecb80e975357b8cea31",
    ["Calendars.ReadWrite"],
  ),
  files: part(
    "files",
    "files.json",
    "0e9364c576e5ae336fd14b82b23401dc1ecde2daf53ac6ded2574069707e504a",
    ["Files.ReadWrite.All"],
    {
      reads: true,
      listed: [],
      writes: { refused: microsoft365FilesListPaths },
    },
  ),
  sites: part("sites", sitesSpec.file, sitesSpec.sha256, ["Sites.Read.All"], {
    reads: true,
    listed: [],
  }),
  channels: part(
    "channels",
    "teams-channels.json",
    "a57a7c8a7f308658e37cd37309d25220572bf90c2c554b2e438219df15961e13",
    ["Team.ReadBasic.All", "Channel.ReadBasic.All", "ChannelMessage.Read.All"],
    { reads: false, listed: microsoft365TeamsReads.channels },
  ),
  chats: part(
    "chats",
    "teams-chat.json",
    "8dbe0cd83c77140d72db74df9b731e86ffbc1ddbeceeee5d15ea08af9387a43c",
    ["Chat.Read"],
    { reads: false, listed: microsoft365TeamsReads.chats },
  ),
  meetings: part(
    "meetings",
    "meetings-calls.json",
    "8841a3250ba947fe5ea608978a766bb69a4244d3da61de4c99de809166feb548",
    ["OnlineMeetings.Read", "OnlineMeetingTranscript.Read.All"],
    { reads: false, listed: microsoft365TeamsReads.meetings },
  ),
});

/** The mail part where the Organization turned sending on: the same pinned
 * spec, one more scope. It stands in place of `mail`. */
export const microsoft365MailSendPart = part(
  "mail",
  mailSpec.file,
  mailSpec.sha256,
  ["Mail.ReadWrite", microsoft365SendScope],
);

/** The sites part where the Organization turned writing to lists' items on:
 * the same pinned spec, `Sites.ReadWrite.All` in place of `Sites.Read.All`
 * and the item writes beside the reads. It stands in place of `sites`. */
export const microsoft365SitesWritePart = part(
  "sites",
  sitesSpec.file,
  sitesSpec.sha256,
  ["Sites.ReadWrite.All"],
  { reads: true, listed: microsoft365SitesWrites },
);

/** Which parts each app of the setting brings: Outlook its mail and
 * calendar, OneDrive the files, SharePoint its sites and the files (whose
 * drive-item operations walk a library's folders), Teams its channels,
 * chats and meetings. */
export const microsoft365AppParts: Readonly<
  Record<string, readonly Microsoft365Part[]>
> = Object.freeze({
  outlook: [microsoft365Parts.mail, microsoft365Parts.calendar],
  one_drive: [microsoft365Parts.files],
  share_point: [microsoft365Parts.sites, microsoft365Parts.files],
  microsoft_teams: [
    microsoft365Parts.channels,
    microsoft365Parts.chats,
    microsoft365Parts.meetings,
  ],
});

/** The setting's switches that change a part: sending mail changes
 * Outlook's mail part, writing lists' items SharePoint's sites part. */
export type Microsoft365Switches = Readonly<{
  sendMail?: boolean;
  writeSites?: boolean;
}>;

/** The parts of the apps the setting turns on, each once, in a fixed
 * order, so the same apps always make the same document. Sending changes
 * only Outlook's mail part, so it needs Outlook; writing lists' items only
 * SharePoint's sites part, so it needs SharePoint. */
export function microsoft365PartsOf(
  apps: readonly string[],
  switches: Microsoft365Switches = {},
): readonly Microsoft365Part[] {
  const wanted = new Set(
    apps.flatMap((app) =>
      (Object.hasOwn(microsoft365AppParts, app)
        ? (microsoft365AppParts[app] ?? [])
        : []
      ).map((item) => item.key),
    ),
  );
  return Object.values(microsoft365Parts)
    .filter((item) => wanted.has(item.key))
    .map((item) =>
      switches.sendMail === true && item.key === "mail"
        ? microsoft365MailSendPart
        : switches.writeSites === true && item.key === "sites"
          ? microsoft365SitesWritePart
          : item,
    );
}

/** The switches a setting turns on. */
export const microsoft365SwitchesOf = (
  setting: Microsoft365Setting,
): Microsoft365Switches => ({
  sendMail: setting.send_mail === true,
  writeSites: setting.write_sites === true,
});

/** Whether a set of parts sends mail. */
export const microsoft365Sends = (parts: readonly Microsoft365Part[]) =>
  parts.some((item) => item.scopes.includes(microsoft365SendScope));

/** The scopes one sign-in asks for: the sign-in's and the union of the
 * parts', in order and once. */
export function microsoft365Scopes(
  parts: readonly Microsoft365Part[],
): readonly string[] {
  return Object.freeze([
    ...new Set([
      ...microsoft365SignInScopes,
      ...parts.flatMap((p) => p.scopes),
    ]),
  ]);
}

/** The identity of the document these parts make: the merge's version and
 * every part's pinned bytes, scopes and kept operations (which keep the
 * draft's `send` and the lists' writes). Kept in the integration's
 * description, so applying again builds nothing while it matches. Version 2
 * dropped the operations that send at once; version 3 (F42 addendum of
 * 2026-12-10) keeps only the listed operations of a part that lists them,
 * so every document of an earlier version is built again once. */
export function microsoft365SpecId(parts: readonly Microsoft365Part[]): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "lazurio.m365.spec.v3",
        parts.map((p) => [p.sha256, p.scopes, p.operations ?? null]),
      ]),
    )
    .digest("hex")
    .slice(0, 16);
}

/** The one Executor integration, its OAuth client (owned by the
 * Environment) and the auth template every sign-in uses. */
export { microsoft365Slug } from "./microsoft365-card";
export const microsoft365Client = "microsoft365";
export const microsoft365Template = "microsoft365";

/** The authorization and token endpoints of the Organization's tenant: a
 * single-tenant app is reached through its tenant, never `common`. */
/** Whether the company app has this return address registered, as Microsoft
 * itself shows without a sign-in: asked for a silent one (`prompt=none`), it
 * redirects with an error only to a registered address and answers anything
 * else with a page of its own. A localhost address's port does not count, its
 * path does. No answer, or any other, is no evidence. */
export async function microsoft365RegistersAddress(
  tenant: string,
  client: string,
  uri: string,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<boolean> {
  const url = new URL(microsoft365Endpoints(tenant).authorizationUrl);
  url.search = new URLSearchParams({
    client_id: client,
    response_type: "code",
    response_mode: "query",
    redirect_uri: uri,
    scope: "openid",
    prompt: "none",
  }).toString();
  try {
    const answer = await fetcher(url.href, {
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    await answer.body?.cancel();
    const target = URL.parse(answer.headers.get("location") ?? "");
    return (
      answer.status === 302 &&
      target !== null &&
      `${target.origin}${target.pathname}` === uri &&
      target.searchParams.get("error") !== null
    );
  } catch {
    return false;
  }
}

export function microsoft365Endpoints(tenantId: string): Readonly<{
  authorizationUrl: string;
  tokenUrl: string;
}> {
  const tenant = encodeURIComponent(tenantId.toLowerCase());
  return Object.freeze({
    authorizationUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
  });
}

/** The auth template of the integration in the tenant: one sign-in asks for
 * every enabled part's scopes. */
export function microsoft365AuthTemplate(
  parts: readonly Microsoft365Part[],
  tenantId: string,
) {
  return Object.freeze({
    slug: microsoft365Template,
    kind: "oauth2" as const,
    label: "Microsoft 365",
    ...microsoft365Endpoints(tenantId),
    resource: null,
    scopes: microsoft365Scopes(parts),
  });
}

/** The company app on this Environment: any Environment of an Organization
 * that set it up (a personal Environment and the person's own computer have
 * none, root decision 0194 point 5). */
export type Microsoft365Here = Readonly<{
  setting: Microsoft365Setting;
  parts: readonly Microsoft365Part[];
}>;

export function microsoft365Here(
  preset: PresetName,
  settings: OrganizationSettingsValues,
): Microsoft365Here | null {
  if (!organizationGoverns(preset)) return null;
  const setting = settings.integrations?.microsoft365;
  if (setting === undefined) return null;
  return Object.freeze({
    setting,
    parts: microsoft365PartsOf(setting.apps, microsoft365SwitchesOf(setting)),
  });
}

/** Whether Microsoft returns a sign-in to this Launchpad's own callback:
 * only where the Organization registered it (the setting's `callbacks`, the
 * projection of the redirect addresses registered at Microsoft); otherwise
 * Entra shows an error page and never returns, so the sign-in goes to
 * Executor's callback on localhost in the Environment browser. */
export function microsoft365Registered(
  setting: Microsoft365Setting,
  callback: string | null,
): boolean {
  return callback !== null && setting.callbacks.includes(callback);
}
