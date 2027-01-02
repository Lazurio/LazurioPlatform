# Integrace: the apps connected to an Environment

Status: implemented (decision F42 with its addenda of 2026-10-11 to 2026-10-14, root
decision 0162 with its addendum of 2026-10-09, plan DEV-6626 tasks 675, 683 and the
Folder part of 681). Lazurio installs its own build of Composio's CLI (F42, addendum
(3) of 2026-10-13: [Lazurio's build](#lazurios-build-of-the-cli)). Whether
Composio is allowed on an Organization's Environment follows the Organization's
settings since decision F45 (root decision 0194, plan DEV-6653 task 693). The
Organization's Microsoft 365 company app (task 685) connects Outlook, OneDrive and
SharePoint directly since F42's addendum (c) of 2026-10-14
([below](#the-microsoft-365-company-app)); Google Workspace's company app is not part
of it yet. The apps of the person's ChatGPT account are off for agents
unless the Organization, or on a personal Environment the person, allows them (F42's
addendum of 2026-10-27, [below](#chatgpt-apps-aplikace-z-chatgpt)).

An **Integrace** is an app or service connected to an Environment. Each has
exactly one **path**: by its own **tool** from Settings → Tools (`gh` for GitHub,
`wacli` for WhatsApp, `gogcli` for Google on a personal Environment, `neon` for
Neon), **directly** through the Environment's Executor, or **through Composio**
with the user's own Composio account (in a Team Environment the Team's Composio
account, [below](#the-composio-organization-of-an-environment)). Users connect,
see and disconnect them in the Launchpad under Apps → Integrace; agents read the
same list with
`lazurio integrations list --json` and use an Integrace where it is connected,
in the order: the tool from Settings → Tools, then Executor, then Composio.
Agents never connect one themselves:
the sign-in is the user's consent, so they send the link to its card.

The first version of Application cards is implemented in [#1648](https://github.com/Lazurio/LazurioPlatform/pull/1648)
and included in v0.1.41. It follows 0162 and 0249 in the
[decision register](decision-register.md). Integrations offers eligible Applications
of the Environment's own Organization with the destination already filled in.
The tile in Apps opens the Application. The first version uses the current sign-in flow. “Remove from Integrations”
removes the selected local connection for everyone in the Environment.
It leaves the saved sign-in in place. Agents may still have access through
another connection. The next step adds short-lived access and verifies that
disabling one Application ends access to it while others keep working.

### Application cards in Integrations

On a private hosted Organization Environment, the page asks
`POST /api/integrations/applications` for `list`, `start` or `remove`. Each
request reads the viewer's account through the configured Environment's
same-origin account relay. The gateway receives only its own session cookie,
with no redirects or remembered rights. The server matches the selection to
a current Application of the owning Organization. Only the server determines
the destination. This viewer-specific list stays separate from the shared
overview and CLI cache.

#### A read for the person asking in Chat

A first-party script in a private, non-sensitive hosted Organization Environment can request
`GET /.lazurio/chat/application/<organization>/<module>`. The two segments
are the Organization slug and Module key. The server accepts no query,
viewer or destination. It requires the same admission and script fetch
checks as Chat pairing. A current account subject and membership of this
Environment in the account document are required. The local Module need
not be present. Check the live handover for the same owner and origins
and the account offer again after reading the state. If the Environment
becomes public or sensitive, withhold the link. A sign-in that has ended
cannot keep the result pending. Overlapping changes through Custom or a
direct disconnect make the result unknown, including on a lost reply.

Only `off` and `expired` include a `link`. It opens the viewer's card in
this Environment, where the normal list reads the current offers again.
Opening the card never starts a sign-in. For `active`, `pending`,
`unsupported`, `unavailable` (no matching offer) and `unknown`, return
only the state. No account names, connection identifiers, pending handles
or Application endpoints leave this read. It never requests tool discovery
or approves a paused execution.

This read verifies the browser's viewer. Chat must independently bind that
viewer to the person asking in the current turn (Lazurio/t3code#388).
A thread, shared connection or CLI invocation cannot establish this.
Never substitute the last browser to visit, a client-supplied result or a
different person's offer. Without a verified binding, give no link and
make no claim that activation is missing.

#### Connection lifecycle

An Application must declare MCP and pass the gateway check before sign-in.
Reuse only an OAuth server with the exact configured endpoint and discovery
address. A display address may omit credentials or a query string. Sign-in requires the
hosted return so cancellation or a restart can prevent a late callback.
Only the initiating viewer receives a pending sign-in handle after a reload.
They can cancel up to handing the code to Executor. Recheck the initiating
viewer and offer before that handoff, then wait for the outcome.
The Application card verifies each connected account separately with
`get_app_context`. The account's subject identifies it. Its username only
labels it and may be missing: the card stays active and shows the label of
the connection in Executor. Without a valid subject the account is unknown.
A successful sign-in alone does not establish a working connection. If
Executor is still discovering tools, refresh that connection once on
`tool_not_found` and repeat the check once.

A confirmed removal deletes only the selected Executor connection. Read back
the connections even if the answer was lost. Keep the server configuration
for explicit reuse and never reconnect on a read. The viewer losing their
offer, an unavailable account and an ambiguous gateway refusal cannot prove
that the connected person lost their final role. Automatic cleanup on
verified loss still needs that distinction (#1647). Saved sign-in and
renewal remain a separate limitation (#1642).

#### Diagnosing an absent or unverified Application card

Keep the offer, sign-in support and working connection separate:

| Observation | What to verify |
| --- | --- |
| No card | The installed Lazurio version; a private, non-sensitive hosted Organization Environment; its owner binding and account relay; the current viewer's `applications` offer for that same Organization. |
| Card says unsupported | The account's optional MCP hint and the gateway probe described below. An absent offer and an unsupported offered Application are different results. |
| Card cannot establish state | Executor availability, an overlapping connection change or a failed account/gateway read. Unknown is no evidence that activation is missing. |
| Sign-in returns but the connection stays unverified | The selected connection's `get_app_context`, including the expected Module, `deployment: "production"`, `channel: "mcp"`, an application role and a valid account subject and username. OAuth completion alone is insufficient. |

The account producer currently derives the offer from Auth's application directory:
the Application's address, `opensInProduction` and the viewer's effective
application role. The production switch is still the deployed mechanism; the
manifest-based replacement in 0249 is a later step. Repository access or an
Organization Owner role alone does not establish an application role. A failed
directory read can omit the offer too. Verify the reason before proposing any
access change. A local Module and a new entry in `src/integrations/catalog.json`
are not prerequisites for these cards.

Auth's directory currently supplies `mcp: null`, which the Dashboard omits from
the account document. Since v0.1.42 ([#1789](https://github.com/Lazurio/LazurioPlatform/pull/1789)),
a missing hint permits the existing gateway probe; only an explicit `false`
rules it out. A successful probe requires `POST <origin>/mcp` to answer `401`
with a Bearer `resource_metadata` challenge, and that same-origin metadata to
answer `200`, identify exactly `<origin>/mcp` and name an authorization server.
The gateway can also answer this challenge for an Application without MCP
(Machines#1382), so it proves neither the backend nor a usable connection.

Read the viewer-specific offer through the page's account relay. The shared
`lazurio integrations list --json` overview does not contain this offer list;
its omission cannot prove that the person has no card. Likewise,
`relay-absent` from `lazurio apps shared` or `lazurio apps open` refers to the
agent-entry `environmentRelaySocket`, not to the browser's account relay used
by Integrations. It does not diagnose the card or its MCP OAuth flow.

Accept a connection with the person's own sign-in in their trusted browser,
then verify the selected account's context and one small permitted read against
the Application's interface. Record the version, outcome and remaining gaps
without credentials or business records. Do not copy a sign-in to another
Environment, grant a role to make the check pass or use a write as a connection
test. Removing a local connection remains a separate explicit confirmation.

## Where things live

| Part | Where |
| --- | --- |
| The path rule (`choosePath`, ported from the approved wireframe) | `src/integrations/path.ts` |
| Whether Composio is allowed (root decision 0194, F45) | `src/integrations/policy.ts` (the shape), `src/organization-settings/governance.ts` (`composioPolicyOf`) |
| The catalog and its shape | `src/integrations/catalog.json`, `catalog-schema.ts`, `catalog.ts` |
| The catalog's curated input and its build | `scripts/integrations-apps.ts`, `scripts/integrations-catalog.ts` |
| Executor's client and reading | `src/integrations/executor-client.ts`, `executor-source.ts` |
| Composio's CLI as a source and a path | `src/integrations/composio-source.ts` |
| Lazurio's build of Composio's CLI (the pin), its installation and update | `src/tools/composio-build.ts`, `src/tools/install.ts`, `src/tools/update.ts` |
| The one list (pure merge) | `src/integrations/model.ts` |
| One reading for the route and the CLI | `src/integrations/read.ts` |
| Connecting and disconnecting; adding, reading and editing a custom MCP server | `src/integrations/connect.ts` |
| A custom MCP server's rules and Executor's shapes of it (shared by the page and the server) | `src/integrations/custom-server.ts` |
| The Microsoft 365 company app: its pinned specs and scopes, its card, building its one document and applying it to Executor | `src/integrations/microsoft365.ts`, `microsoft365-card.ts`, `microsoft365-executor.ts` |
| The routes | `src/launchpad/integrations-routes.ts` |
| The page | `src/launchpad/integrations-view.ts` and `custom-server-form.ts` (pure), `integrations-panel.ts` (DOM) |
| `lazurio integrations list` | `src/integrations/cli.ts` |
| The Folder's texts | `src/folder/render.ts` (`integrationsSection`), `src/folder/manual.ts` |

## The path rule

`choosePath` is the wireframe's rule, with a test for every branch
(`tests/integrations-path.test.ts`):

1. A connected tool made for the app wins; its card offers nothing else. An
   account of the app left directly or through Composio is spare beside it, as
   in point 2 (until 2026-10-19 such an account was drawn as if it were used).
2. One app, one path: an app already connected keeps its way, přímo before an
   older Composio one. An account left on the other way is marked spare
   ("nepoužívá se") and may be disconnected.
3. Directly where it is just as easy: an official MCP server that registers
   itself (dynamic client registration, a client ID metadata document) or needs
   no sign-in, or a company app the Organization set up. Only where Executor is
   part of the Environment (`Rules.direct`): Lazurio sets it up here (decision
   F44's context: a Remote Environment's operator account) and its row in Settings →
   Tools says it is installed. Elsewhere, as on a user's computer until F44's
   second wave or before F44's setup ran, the reading says `absent` and an app
   goes the next way instead of a dead end. An Executor that is part of the
   Environment but down or answering unexpectedly keeps the direct path; the
   page says why it cannot connect now.
4. Through Composio where it is allowed (`composioPolicyOf`, below), after
   signing the user's Composio account in where it is not signed in yet.
5. Without either: an Organization's company app
   first (its Organization Admin sets it up in the Dashboard, anyone else asks the Organization Admin), then
   Composio not allowed (whoever decides allows it, anyone else asks), then the
   app's own tool, else nothing.

A tool counts as connected when agents use it (required, or switched on in
Settings → Tools), it is installed and its sign-in probe says signed in; `gogcli`
counts only on a personal Environment and the user's own computer.

**An app that its tool connects** (Matěj 2026-10-28) shows the line "Připojuje se
nástrojem <tool>." and the button "Připojit" (`open-tools` with its `tool`). Before
this, the button said "Otevřít Nástroje" and only switched the page to Settings →
Tools, where nothing showed which row to use.
- **Where the tool has its own sign-in** (wacli's QR code, gh's device code), the
  click opens that dialog over Integrace, as the tool's row would (`tools.connect`,
  `openSignIn`). The page reads the tools first where it has no reading yet.
- **Otherwise** (a tool an agent sets up, or one that is signed in but off for
  agents), Settings → Tools opens at the tool's row (`tools.reveal`). The row is
  scrolled to the middle and tinted with the accent for a moment; the mark ends on the
  row drawn at that moment. The control the user acts on next takes the focus
  (`revealControl`): the sign-in or installation, "Link SSH key" or the setup with an
  agent, else the switch. A row the Organization decides has nothing to act on, so the
  row itself takes the focus, with its sentence why. A disabled control never does.

Začínáme's GitHub and Composio steps, and Composio's card, use the same reveal where
their sign-in cannot open. Composio
counts when it is allowed, switched on for agents, installed and signed in.

Whether Composio is allowed is one rule over the Organization settings the Folder
records (`composioPolicyOf(preset, settings)`, decision F45): on an Organization's
Environment whose Organization says `integrations.composio.allowed: false` it is
`{allowed: false, source: "organization"}`, so no app goes through Composio, its
accounts are not asked for, and an app only Composio connects says the company has
it off (its Organization Admin: "Povolit Composio", which opens the Organization in the
Dashboard; anyone else: "Požádat Admina Organizace"). Where the Organization says `true` it is
`{allowed: true, source: "organization"}`; where it says nothing, and on a personal
Environment or the user's own computer, `{allowed: true, source: "environment"}`,
as since F18. The page, the rule and the reading read only this; a test may give
its own policy (`IntegrationsHost.policy`). The Organization's company app is
`Rules.companyApps`: `microsoft` on every Environment of an Organization whose
Microsoft 365 setting the Folder records (`microsoft365Here`), where its one card
"Microsoft 365" takes the place of Outlook's, OneDrive's and SharePoint's.

## Executor API (Executor 1.6.10)

Executor (github.com/UsefulSoftwareCo/executor, MIT) is a required part of every
Environment; Lazurio installs it, runs it as the account's service and registers
it with the agents in a Remote Environment (decision F44, `src/executor/`, plan
DEV-6626 task 684; a workstation is its second wave). The Launchpad talks to it
over the typed HTTP API its own console uses; users never need the console. The
facts below were read from the source of tag `v1.6.10` on 2026-10-09
(`apps/local/src/serve.ts`, `serve-shared.ts`, `auth.ts`,
`packages/core/api/src/**`, `packages/plugins/mcp/src/**`,
`packages/core/sdk/src/**`, `packages/hosts/mcp/src/tool-server.ts`).

### Reaching it

- `executor install` runs the daemon as the account's service on
  `127.0.0.1:4789` (`daemon run --port 4789 --hostname 127.0.0.1`). Other ways
  of starting it default to 4788; the Launchpad asks only 4789.
- Everything under `/api` and `/mcp` needs `Authorization: Bearer <token>`,
  compared in constant time; the token is `{"token": "…"}` in
  `~/.executor/server-control/auth.json` (or `$EXECUTOR_DATA_DIR`), written 0600.
  A refused token is `401` in plain text. Exempt: `GET /api/health` (`ok`), the
  OAuth callback and the client ID metadata documents.
- There is no Host check: the token is the only boundary. So the Launchpad sends
  it only after `lsof` proves that every listener of the port is 127.0.0.1 of
  this account's processes, reads it from an owner-only regular file (one link,
  no group or other bits, no symlink, unchanged while read) for every call, and
  never returns, logs or keeps it.
- The client connects with `node:http` and an agent of its own: Bun's `fetch`
  honours `HTTP_PROXY`/`ALL_PROXY` even for 127.0.0.1 and would hand the token
  to a proxy. No redirect is followed; an answer is bounded in time (15 s, 60 s
  for probes) and size (2 MiB) and must be JSON.
- `/api` is stripped and the rest is Executor's Effect HttpApi: REST groups,
  no version segment, no pagination. Errors are tagged JSON
  (`{"_tag": "ConnectionAlreadyExistsError", …}` with 409, 404, 400; storage and
  defects `{"_tag": "InternalError"}` 500).
- No endpoint tells the running version (`server.json` names it); none lists
  the integrations.sh catalog (the daemon caches it in
  `~/.executor/cache/integrations.json`; the console asks integrations.sh from
  the browser).

### What the Launchpad uses

| Call | Shape |
| --- | --- |
| `GET /api/integrations` | `[{slug, name, description, kind, canRemove, canRefresh, authMethods, displayUrl?}]`; `kind` is the plugin (`mcp`, `openapi`, `graphql`); static namespaces (Executor's own tools) are left out, and so is an integration whose slug Lazurio cannot carry in an address (Executor keeps one it is given), with its connections |
| `GET /api/integrations/<slug>` | one of them; `authMethods: [{id, label, kind: oauth\|apikey\|header\|none, template, oauth?: {discoveryUrl?, scopes?, …}}]` |
| `POST /api/executions` | Application cards call only `get_app_context` on the selected connection. No automatic approval. A paused or unverified result gives no positive connection status. |
| `GET /api/connections` | `[{owner: org\|user, name, integration, template, identityLabel, lastHealth: null\|{status, identity?, …}, …}]`; no id: a connection is `(owner, integration, name)`; `status` is `healthy`, `expired`, `misconfigured`, `degraded` or `unknown` |
| `POST /api/connections` | `{owner, name, integration, template}` with exactly one of `value`, `values` or `from`; template `none` with `values: {}`, a custom server's keys as `values` by input; an account's values are only ever given here: `PATCH` changes its label and description, no call returns them |
| `GET /api/connections/<owner>/<integration>/<name>` | one connection, the shape of the list's; read back after creating or signing in again |
| `POST /api/connections/<owner>/<integration>/<name>/refresh` | re-syncs its tools (the array of them); fails when the server does not answer as it should |
| `POST /api/connections/<owner>/<integration>/<name>/health` | Executor's liveness check (for MCP: dial the server, list its tools) → `{status, checkedAt, …}`, kept as the connection's `lastHealth` |
| `DELETE /api/connections/<owner>/<integration>/<name>` | `{removed: true}` |
| `POST /api/mcp/probe` | `{endpoint, headers?}` → `{connected, requiresAuthentication, requiresOAuth, supportsDynamicRegistration, toolCount, …}`; up to about 60 s |
| `POST /api/mcp/servers` | remote `{transport: "remote", name, endpoint, slug?, remoteTransport: "auto"}` with `auth: {kind: none\|oauth2}` or `authenticationTemplate: [{slug: "apikey", type: "apiKey", headers: {Authorization: ["Bearer ", {type: "variable", name: "token"}], <header>: [{type: "variable", name: "header-<header>"}]}}]` (the request-shaped dialect, stored as canonical placements); command `{transport: "stdio", name, command, args, cwd?, env?}`, `env` one-shot values that become the account's (a `stdio_env` method names them) → `{slug}`; the slug is the name in lower case with `_` for anything else; 409 when the slug exists; a command server gets its `org/default` connection at once, a remote one does not |
| `GET /api/mcp/servers/<slug>` | `{slug, config: {transport, endpoint\|command, args?, cwd?, env?, headers?, authenticationTemplate, …}}` or `null`; `env` and `headers` are a static environment and static headers set elsewhere, never shown or passed on; `authenticationTemplate` names the keys (placements, `stdio_env` vars), never a value |
| `POST /api/mcp/servers/<slug>/config` | `{config}` replaces the whole config (canonical shape); the tools are synced again on their next read; the connections stay |
| `PATCH /api/integrations/<slug>` | `{name}` renames it; the slug stays |
| `DELETE /api/mcp/servers/<slug>` | `{removed: true}`, with the clients registered for it |
| `GET /api/tools?integration=<slug>` | its tools (counted for a custom server) |
| `POST /api/oauth/probe` | `{url}` → `{authorizationUrl, tokenUrl, registrationEndpoint?, resource?, scopesSupported?, issuer?, clientIdMetadataDocumentSupported?, …}` |
| `POST /api/oauth/clients` | a public client of the client ID metadata document `https://executor.sh/api/oauth/client-id-metadata/local.json` (loopback redirect URIs on any port), `clientSecret: ""`; the company app's manual client `microsoft365` (`clientId` the setting's `client_id`, `clientSecret: ""`: a public client); replaces a client of the same `(owner, slug)` |
| `POST /api/oauth/clients/register-dynamic` | RFC 7591 registration, reused when it matches the exact `redirectUri`: the Launchpad's `<entry>/api/integrations/oauth/callback` on a Remote Environment, else (or after the server refused it, 400) `http://localhost:4789/api/oauth/callback`; `clientName` `Lazurio` |
| `POST /api/openapi/specs` | `{spec: {kind: "blob", value} \| {kind: "url", url}, slug, name, description, authenticationTemplate: [{slug, kind: "oauth2", authorizationUrl, tokenUrl, resource, scopes}]}` → `{slug, toolCount}`; 409 when the slug exists; Executor parses a JSON spec of at most 32 MiB and compiles it (the company app's merged document is about 12.6 MiB) |
| `GET /api/openapi/integrations/<slug>/config` | `{specUrl?, authenticationTemplate}` of an OpenAPI integration (never the spec), or `null` |
| `POST /api/openapi/integrations/<slug>/spec` | `{spec: {kind: "blob", value}}` replaces the spec in place; connections stay |
| `POST /api/openapi/integrations/<slug>/config` | `{authenticationTemplate, mode: "replace"}` replaces its auth template |
| `GET /api/oauth/clients` | the clients, `[{owner, slug, grant, authorizationUrl, tokenUrl, clientId, origin: {kind}}]`, never a secret |
| `POST /api/oauth/start` | `{client, clientOwner, owner, name, integration, template, newConnection?, identityLabel?, redirectUri?}` → `{status: "redirect", authorizationUrl, state}`; `redirectUri` the address the client was registered with, Executor's own callback without it |
| `GET /api/oauth/callback?state=…&code=…` | Executor's own callback (`error`, `error_description`, `domain`, `site` too): exchanges the code, syncs the tools in the background, tells the long poll and answers its popup page, on a failure too |
| `GET /api/oauth/await/<state>` | a long poll of up to 25 s: `null` (pending) or `{type: "executor:oauth-result", ok, …}`, answered once |
| `POST /api/oauth/cancel` | `{state}` |

Executor's OAuth callback is `http://localhost:4789/api/oauth/callback` on the
Environment, reachable only from a browser there. So on a Remote Environment the
Launchpad registers the client for its own address instead,
`<entry>/api/integrations/oauth/callback` (decision F42, addendum of 2026-10-13):
the user signs in in a window of their own browser, the server returns it to the
Launchpad through the gateway (whose session cookie is `SameSite=Lax`, sent on that
top-level navigation), and the Launchpad hands the return to Executor's callback.
A server that refuses that address (some register only loopback addresses, RFC
8252) or offers only a client ID metadata document (whose addresses are loopback)
returns to Executor's callback on localhost, so the user signs in where that
address is the Environment's own: in the [Environment browser](environment-browser.md)
on a Remote Environment (the Launchpad opens the authorization URL there and shows
its view in the right panel) and in their own browser on their computer. A Remote Environment
without the Environment browser cannot finish such a sign-in, and says so.
Connections are created with owner `org`: the Environment is one boundary.

**A sign-in Lazurio App carries (#1633, `src/launchpad/app-return.ts`).** The
computer's browser does not know the Environment's address without a system VPN,
so a sign-in started in Lazurio App returns to a port of the app, which hands
the answer over its own network.

1. The page says in `POST /api/integrations/connect`, `custom/add`,
   `custom/update` or `custom/reconnect` that the app shows it (`browser: "app"`).
   It does so only where the app's User-Agent carries `LazurioIntegrationReturn/1`;
   an older app and every browser sign in as before.
2. Where the server registers clients dynamically over plain HTTPS addresses, or
   the app is Microsoft 365, the Launchpad answers a handle and an address
   (`handOver`, `/api/integrations/app-return?session=…`) and starts nothing.
   Elsewhere (a client ID metadata document only, keys, Composio, an
   Organization's Application) it answers as before. A new or changed server is
   saved first; one whose sign-in then cannot start is removed again.
3. The page goes to that address. The app stops the navigation, so the page
   stays, and posts `…/app-return/start` with its port and its account's subject,
   in the session of the window. It opens the answered address in the computer's
   browser and posts the service's answer to `…/app-return/finish`, once.
4. The page polls the handle as any sign-in and can cancel it. It never gets the
   authorization URL, the port or the answer. A handle nobody takes over ends in
   30 seconds.
5. Where the app has no signed-in account to name, it takes nothing over. The
   address then starts the sign-in as for any browser and redirects to the
   service, which returns to the Launchpad's own address: this works where the
   computer has its own connection to the Organization's network.

`start` needs the gateway (`bindIntegration`, below), so a Launchpad without one
hands nothing over. For Microsoft 365 the app needs
`http://localhost/api/oauth/callback` registered for this very tenant and client,
and the setting does not prove it: an Organization that registered its Launchpads'
callbacks may not have it. So the Launchpad asks Microsoft
(`microsoft365RegistersAddress`): a silent sign-in (`prompt=none`) is redirected
with an error to a registered address only. It is asked before the hand-over, and
a yes is kept for ten minutes, as long as a sign-in may last. Without a clear yes
the company app signs in as before, with `setup: "microsoft-localhost"` in the
answer, and the page says which address the administrator adds.
A sign-in that ends for multi-factor authentication offers no retry in the shared
Environment browser.

In Lazurio App of any version the page opens a service's address directly. The
empty window it claims in a browser would be closed by the app at once and read as
the person giving up. Where the app does not carry a direct sign-in, an older app
included, the page says while it waits that the browser may not get back, and
offers Composio where it has the app and is allowed (`browserSignInText`). The
offline guide (`src/shell/offline-page.ts`), which a browser that once opened the
Launchpad shows at an address it cannot reach, does the same at the return's
address instead of telling the person to turn on Tailscale.

**Desktop return in the connection core (#1633).** The hand-over above selects
this mode. For a direct catalog MCP sign-in, a new custom OAuth server or a
custom reconnect, an admitted host can supply a single-use attempt with a
reserved localhost port. Executor must dynamically register or reuse a client
for that exact callback and start the flow with the same address. The core
checks the configured MCP endpoint and discovery address, the registered
client, provider endpoints and resource before it hands out the authorization
URL and again before forwarding the result. The URL must carry the matching
resource, client, callback, state and S256 challenge. A refusal ends the attempt
without switching browsers. A new port can require a new registration.

This path requires HTTPS addresses without credentials, queries or fragments.
Metadata-document-only providers and changing an existing server's configuration
are outside this desktop path. Organization Applications keep their hosted flow.

**Hosted continuity (#1633).** The host can bind a desktop attempt to the
signed-in account's full issuer and subject using `bindIntegration`. It must
supply that identity from the authenticated app. For both the initial POST and
a matching return, the hosted check requires same-origin admission, asks the
configured gateway again without the two-minute cache, and uses that same
session to read the account through the Environment's fixed relay. The account
must still list this exact Environment and Apps origin. Gateway identity headers
remain specific to vault membership (F11).

The attempt retains a session digest. Reassembling the same cookie from chunks
is allowed. A replaced cookie requires a new attempt even if the account is
unchanged. A failed check on a matching return cancels the flow before delivery
to Executor. This check alone does not authenticate the app or grant an
operation: whoever is admitted to the Environment may connect its Integrations,
with or without the app. The app binds the attempt to the page it began on.
Sign-ins with real providers in packaged builds on Windows and macOS are still
to be verified.

**Which integration is an app's.** Only a remote MCP server at the catalog's
endpoint (the same scheme, host and path; Executor shows a remote server's
endpoint as `displayUrl`), whatever its slug. A slug is never enough: an
integration that holds an app's slug and points elsewhere, or runs a command, is
another server. It is listed among the custom servers with its real address,
never under the app's card. Connecting the app then neither reuses it nor
replaces it: the connect refuses with `integration-conflict` before anything is
probed, added or connected, and the user removes that server in Vlastní first.
It refuses even where the app's own server is there too under another slug:
agents find Executor's integrations by slug, so the squatter goes first. The catalog keeps one app per integration
slug and per endpoint, so the mapping is never ambiguous. The company app's one
OpenAPI integration (`m365`, [below](#the-microsoft-365-company-app)) is its card's
by its slug and only as an OpenAPI integration; another kind under that slug is
never reused (`integration-conflict`). No other API integration counts as an
app's.

**Signing an account without sign-in in again** is a real retry: Executor
re-syncs its tools (`…/refresh`) and checks it (`…/health`), and the Launchpad
reads it back. It answers `connected` only when Executor then reads the account
as working, and otherwise `still-failing`, never a success it did not see. The
same applies when "Připojit" without a name meets the app's existing default
account. A new account is read back after it is created, too.

**An account's state** is Executor's last verdict (`lastHealth.status`): none,
`healthy` and `unknown` read as connected, `expired` as expired, and
`misconfigured` and `degraded` as failing (a custom server "Nepodařilo se
spustit"). `degraded` says that Executor's last check reached no working server
for a reason other than the credential. Executor 1.6.10 adds a server it cannot
reach all the same and stamps its connection `degraded` with `reason:
tool_sync_failed`; a later check (`…/health`) replaces that with its own
verdict, such as `probe_failed`. The Launchpad therefore reads the status and
never the reason (#322).

### Approvals

Executor approves only the calls that go through its tool invocation
(`executor.execute()`): the MCP `execute` tool of `executor mcp` and `POST
/api/executions`, which `executor call` uses. The typed API above, the console's
own, has no approval step.

- A call needs approval when a policy says `require_approval` or the tool is
  annotated `requiresApproval`. MCP tools get it only from an explicit
  `destructiveHint: true` (`readOnlyHint` is ignored; a tool without annotations
  runs at once); an OpenAPI operation with POST, PUT, PATCH or DELETE and a
  GraphQL mutation need it. Executor's management tools (`addServer`,
  `connections.create`, `oauth.start`, the policy tools…) need it too. No policy
  exists by default.
- `executor mcp` runs in the elicitation mode `model` by default. A call that
  needs approval returns at once to the agent as `waiting_for_interaction` with an
  `executionId`; the agent itself resumes it with the MCP tool `resume`
  (`accept`, `decline` or `cancel`). No console and no user's prompt is
  involved, and an MCP client without elicitation support is unaffected.
- `executor call` pauses the same way; `executor resume --execution-id <id>
  --action accept` resumes it (pauses of the two paths are separate).
- So a write never waits for a console approval nobody can give. The approval is
  the agent's, and Lazurio does not change Executor's policy: the Folder tells
  agents to accept such a pause only for a Draft or for a Publication the
  user explicitly approved, and to decline it otherwise
  (the Folder's `manual/working-here.md`, Integrace). Making Executor ask the user instead
  (elicitation mode `browser` or `native`) would be a change of F44's agent
  registration (`src/executor/agents.ts`) and is not made here.

## Custom MCP servers (Vlastní)

Apps → Integrace → Vlastní lists the custom MCP servers in Executor and adds them as
Codex Desktop's "Connect to a custom MCP" does (decision F42, addendum of
2026-10-11, which maps every field onto Executor 1.6.10 and names the two Codex
fields left out). "Přidat MCP server" opens `/integrations/custom/new`, a server's
name `/integrations/custom/server/<slug>`, the same page filled in. Agents add one
only on the user's explicit instruction and only without keys (the prepared prompt
of Settings → Tools); a key is entered on this page, by the user. The page explains
none of what follows in text of its own, as Codex's does not: this section is where
it is said.

- **STDIO**: Název, Příkaz ke spuštění (as typed, never split), Argumenty (one row
  each), Proměnné prostředí (key and value), Pracovní složka (absolute or `~/…`,
  resolved against the account's home). Executor spawns the command without a shell;
  the command gets the MCP SDK's safe list of the daemon's variables and the proxy and
  CA variables, nothing else, so there is no passthrough.
- **Streamable HTTP**: Název, URL (https, or http to `localhost`, `127.x.x.x` or
  `[::1]`), Bearer token (the token itself, masked), Hlavičky (key and value).
  Executor resolves no header from its environment, so there are no headers from
  environment variables. Without keys the address is probed and a server that needs
  a sign-in starts it; with keys it is probed with them.
- **A save that does not go through adds nothing** (#1345). Executor writes the
  server before its sign-in starts or its account is created; when that later
  step fails, the Launchpad removes the server again, so the same save can be
  tried again. The page says why where it can: the server's sign-in service
  refused to register Lazurio (`registration-refused`, with the provider's
  HTTP status or error code where Executor reports it, #1092), or the server could not
  be connected (`connect-failed`). Where the server cannot be removed again
  either, the answer is `added-unconnected` and the page says the server is
  there without an account, to be removed in Vlastní and added again; where
  the outcome is not known (an answer to the write, to the account's creation
  or to the removal was lost, timed out or was not JSON, or Executor stopped
  answering), the answer is `added-uncertain`: nothing is removed by a guess at
  its slug, a server whose account may exist is never removed, and the page
  says what to check in the list before removing anything (connected: done;
  not connected: remove and add again; not listed: add again).
  `added-unconnected` is only said where the failed step answered and the
  removal was refused. A change of a server that exists
  (`custom/update`) that fails says the server stays and may be changed in part
  and not connected, never that it was not added; an Executor that stopped
  answering past the probe is `changed-executor-unavailable`. The journal's
  `custom-add` and `custom-update` lines of a failure name the `step` (`probe`,
  `write`, `sign-in`, `connection`; for a change also `rename`, `config`,
  `account-remove`), the answer's `status` and Executor's error tag (`error`),
  never a value or a message; `custom-add` also `server: removed`, `kept`, `unknown` or
  `none`. A remote server listed without any account (a sign-in that was never
  finished) reads "Nepřipojeno", never "Připojeno · N nástrojů".
- **Keys.** Every value of an environment variable, the Bearer token and every header
  value is a key: it goes only to this Environment's Executor, as the values of the
  server's one account (`org/default`), the Bearer token as `Authorization: Bearer
  <token>` and each header as an input of its own (`header-<name>`), and it is never
  shown again. The page sends it once and keeps no copy; no answer, journal line or
  Folder file carries it; an edited server's key fields open empty, marked
  "Uloženo". Executor's config of the server names the keys only; Lazurio sets no
  static header or static environment, which Executor's API and its agents'
  `getServer` tool would return as they are.
- **Editing.** The name is changed in place and the slug stays; the command, the
  arguments, the working directory or the address replace the config
  (`POST /api/mcp/servers/<slug>/config`, everything the page does not show carried
  through); the type stays. A stored key's field opens empty in the state
  "Uloženo": left empty, it keeps the stored value. Executor keeps an account's
  values together and never returns or patches one of them, so an account cannot be
  changed key by key: while no key changes the account stays, and once one does (a
  new value, a key added or removed, the Bearer token added or removed) the account
  is created anew with every key. Then every stored key's field turns to
  "Zadejte znovu" and Save waits until each is typed again. The page says this only
  through those two states; there is no line or note explaining it. An address left
  as shown keeps the stored one with its query; a new address is a change of the keys
  for a server that has any, since it is probed and reached with them, so its stored
  keys turn to "Zadejte znovu" too (a server without keys just moves).
- **Checked twice.** The page and the server share the rules
  (`src/integrations/custom-server.ts`): what the page refuses as the user types, the
  route refuses before Executor is asked.
- **An Organization's Application: a lasting connection** (Lazurio/LazurioPlatform#1076).
  For a server at `https://<module>.<organization>.lazurio.app/mcp`, the reading tells
  `lasting`: whether its sign-in was granted `offline_access`, read from the scopes
  Executor recorded for it (`oauthScope` of `GET /api/connections`). Executor asks for
  the scopes the Application's protected-resource metadata offer, which hold
  `offline_access` since 2026-11-19, so a new connection lasts. One signed in before
  holds only the issuer's sign-in session (7 days idle, 30 at most) and then expires;
  nothing converts it. The row then says "Toto připojení časem vyprší. Když ho
  připojíte znovu, vydrží i delší přestávky." and offers "Připojit znovu", which signs
  the same account (`org/default`) in again (`POST /api/integrations/custom/reconnect`,
  `{id}`, answered as a connect); an expired Application's sign-in says "Přihlášení
  vypršelo" and offers the same. `lasting` is null for every other server and where
  Executor recorded no scope; a server with keys or a command is never signed in
  again.

## Composio (`composio` 0.4.x)

Read from the CLI's source (ComposioHQ/composio, `ts/packages/cli`, 2026-10-09). The
Environment runs Lazurio's build of it, which differs in two commands
([below](#lazurios-build-of-the-cli)); what follows holds for both where it does not
say otherwise.

- `connections list` prints `{<toolkit>: [{status, alias?, word_id?,
  permission_group}]}` on stdout, every status, an alias only where a toolkit has
  several accounts, no ids. Lazurio's build prints on every entry its `id` too, its
  `alias` wherever it has one and `display_name` where Composio knows the provider's
  identity. Statuses map to four states: `ACTIVE` connected;
  `EXPIRED`, `REVOKED` expired; `INITIATED`, `INITIALIZING` pending; anything else
  failed. Only a connected account connects its app: one whose sign-in expired or
  failed is listed with its state, and the app is not connected. A pending
  account is a sign-in: `link --no-wait` creates it at once, and one that is
  never finished stays pending in Composio, which its dashboard does not show. The
  reading lists a pending account only where a sign-in started in this Launchpad
  that still waits may be it (`pendingOfSignIns`): each sign-in keeps the word ids
  of its toolkit's pending accounts read just before its link, and an account
  belongs to the sign-in after whose start and before the next one's it appeared
  (ended and cancelled sign-ins count while their sessions are kept). One sign-in
  of a toolkit starts at a time, its snapshot, link and session in that order, so
  the sessions keep the links' order. None is listed where those word ids could
  not be read. The Launchpad reads again when a sign-in starts, ends or is
  cancelled.
- `link <toolkit> --list` prints `{toolkit, total, items}` with the active accounts,
  their ids, word ids and aliases (an alias of `null` where the account has none);
  the Launchpad checks a second account's name against it before linking (the CLI
  asks for one only after it created the link), and the reading takes a single
  account's name from it (see [Account names](#account-names-and-composios-dashboard)).
- `whoami` prints `{account_type, email, current_org_name, …}`: the sign-in probe
  of Settings → Tools reads the account and its current organization, and the
  reading uses that organization for the link to Composio's dashboard. It prints
  the same line with `"email": null` for a key Composio refuses and for a CLI that
  does not reach Composio, so `orgs list`, whose failure carries Composio's answer,
  tells them apart: a refused key is a sign-out (`composio.signIn` of the reading is
  then `{state: "lapsed", renew}`, `renew` being Settings → Tools, and the page offers
  "Přihlásit znovu"), anything else is a source not read. Where no key is stored it
  prints nothing (#1946).
- `link <toolkit> --no-wait --no-browser [--alias <name>]` prints `{status:
  "pending", connected_account_id, redirect_url, toolkit}`. The URL must be https
  on `composio.dev`; it is answered only to the request that started the link and
  opened in a window of the user's browser (Composio's page, no callback on the
  Environment). A toolkit without Composio-managed sign-in prints only a URL of
  Composio's dashboard, opened the same way. A link lives ten minutes; the page
  asks every two seconds whether its account is active.
- `connections remove <selector>` asks for a confirmation and, without a terminal,
  removes nothing; Composio's own CLI has no `--yes` (0.4.2 and 0.4.3, and `next` on
  2026-10-12; proposed upstream in ComposioHQ/composio#4817), Lazurio's build has it
  (and `-y`). The Launchpad removes only when `connections remove --help` offers
  `--yes` and never answers the prompt for the user. The reading says whether it
  does (`composio.disconnect`, read with the accounts), and only then the page offers
  "Odpojit" for a Composio account; the route still answers `disconnect-unsupported`
  to a request without it. The selector is the account's id where the list gives one
  (Lazurio's build), else its word id. Composio's accounts belong to the Composio
  account and its organization, so disconnecting reaches every Environment signed in
  the same way.

- `orgs list` prints `[{id, name, is_selected_global_org}]` (the JSON array on
  stdout, after the CLI's own lines), and `orgs switch --org-id <id>` makes one
  organization current. The CLI has no command that creates one, and Composio's
  API documents only `GET /api/v3.1/org/list`.

Every process gets only `PATH`, `HOME`, the XDG base directories and `NO_COLOR`,
runs in its own process group and is bounded (15 s); its raw output is never
returned or logged.

### Lazurio's build of the CLI

Decision F42, addendum (3) of 2026-10-13 (Matěj's decision), and its note of
2026-10-19. Composio's stable CLI cannot remove an account without a prompt, names no
account but by an alias and notices a finished sign-in late, so Lazurio installs its
own build until a stable release of Composio's has all four changes (proposed
upstream in ComposioHQ/composio#4817, issue #4816, and #4809; the login's poll and
the organizations' dates not yet).

- **The build.** Composio's stable 0.4.3 with exactly four changes, the GitHub
  release `@composio/cli@0.4.3-lazurio.3` of the fork Lazurio/composio (assets
  `composio-<target>.zip` and `checksums.txt`, as Composio's); `composio --version`
  prints `0.4.3-lazurio.3`. `connections remove <account> --yes` (and `-y`) removes
  without a prompt; `connections list` prints on every entry its `id` (`ca_…`), its
  `alias` wherever it has one (a toolkit's only account too; `alias: null` may stand
  for none) and, where Composio knows the provider's identity, `display_name`
  (trimmed, at most 200 characters), for example `{"gmail":[{"id":"ca_example123",
  "status":"ACTIVE","alias":"work","word_id":"castle","display_name":
  "ada@example.com","permission_group":null}]}`. `composio login --poll`, and the
  browser wait of `composio login`, check a pending login every 5 s for up to 10
  minutes (`--key`: about 75 s), where Composio's own pause doubles from the sixth
  check on (checks at about 0, 5, 10, 15, 20, 25, 35, 54, 92 and 169 s), so the
  Launchpad's Composio dialog noticed an "Authorize" up to about a minute late
  (Lazurio/composio#3, since 0.4.3-lazurio.2). `orgs list` prints each
  organization's `created_at` as Composio's API returns it, by which a personal
  Environment finds the account's default organization, its oldest
  (Lazurio/composio#4, since 0.4.3-lazurio.3; F42, addendum of 2026-10-26). Its
  `composio upgrade`, update check, skill installation and companion self-repair
  default to the fork's releases.
- **The pin** is one constant, `composioBuild` (`src/tools/composio-build.ts`): the
  fork, the version and its tag, and the commit of the fork's installer
  (`installerCommit`). The tag and the commit come from the same release of the fork
  and change together, in one reviewed change; the constant goes, and the recipe
  returns to Composio's installer and latest stable release, once Composio's own
  stable CLI has all four changes.
- **Installation** (`lazurio tools install composio`, Settings → Tools): Composio's
  installer from Lazurio's fork, pinned by commit
  (`https://raw.githubusercontent.com/Lazurio/composio/<installerCommit>/install.sh`;
  pinned by commit, the URL is immutable), downloaded into a private file first and
  run with `COMPOSIO_INSTALL_PLUGINS=0`,
  `COMPOSIO_INSTALL_SHELL=none`, `COMPOSIO_INSTALL_HELP=0`,
  `COMPOSIO_GITHUB_OWNER=Lazurio`, `COMPOSIO_GITHUB_REPO=composio` and
  `COMPOSIO_INSTALL_VERSION=@composio/cli@0.4.3-lazurio.3`. It downloads the release's
  archive for the platform, checks it against the release's `checksums.txt`, publishes
  the bundle into `~/.composio` beside the files already there and links
  `~/.local/bin/composio`. The installer served at `https://composio.dev/install`
  cannot install the build: it accepts an explicit version only as `X.Y.Z` or
  `X.Y.Z-beta.N` (`normalize_version`) and "latest" only among plain
  `@composio/cli@X.Y.Z` tags. The fork's `install.sh` is Composio's with that one
  check widened to accept `X.Y.Z-lazurio.N`, a source of `Lazurio/composio` strict
  (no `checksums.txt`, no entry or no SHA-256 tool is an error) and
  `COMPOSIO_INSTALL_SHA256`; everything else is Composio's installer. The Launchpad
  passes the SHA-256 of the archive the installer downloads (`composioBuild.archives`), so the
  installer refuses any other archive before it extracts or replaces anything: a
  refused installation or update changes nothing. The installation is done only when
  `composio --version` then prints exactly `0.4.3-lazurio.3`. Were another version to
  run after an installer that ignored the pins, it would fail at `verify`
  (`version-mismatch`), and what runs would stay.
- **Update** (`lazurio tools update composio`; "Aktualizovat" / "Update" in Settings →
  Tools): the same installation again, whatever runs now (Composio's stable CLI, an
  older build, a newer release of Composio's), in place: the bundle in `~/.composio`
  replaced, the sign-in (`~/.composio/user_data.json`) and the link kept. Never beside
  a composio elsewhere on PATH (`preflight`, `installation-elsewhere`), never without
  the user's request (decision 0161): no rollout, `lazurio update` or Launchpad start
  runs it. The tools reading carries the pin (`pinned`); a composio that is not the
  build says so in its Details and its row offers "Update" where the update can work.
  Not `composio upgrade`: it takes the highest non-prerelease release by semver, so
  from the build it moves to newer builds of the fork rather than the pinned one, from
  Composio's CLI it reaches the fork only with `GITHUB_*` overrides, and it also
  installs the CLI's skill for Claude Code, which the installation keeps out.
- **The same update from Integrace** (decision F42, addendum (b) of 2026-10-14). Where
  Composio is on here (allowed, installed, signed in, on for agents) and its row in
  Settings → Tools offers "Update" (`pinnedUpdateOffered`, `src/tools/pin.ts`, one
  rule for both pages), the reading's `composio.update` is true and Apps → Integrace
  shows one line above the apps on Vše and Připojené: "Aktualizujte Composio, ať tu
  můžete účty odpojovat a vidět jejich jména." ("Update Composio to disconnect
  accounts here and see their names.") with "Aktualizovat" ("Update"). The click is
  the consent and posts `/api/tools/upgrade` (`{tool: "composio"}`), the same route
  and core as Settings → Tools. From the click until the reading after a finished
  update the line says "Aktualizuji Composio…" with a spinner and its button waits;
  then the page reads again (`?refresh=1`), the line goes, and "Composio je
  aktualizované." stands under the tabs. Any other answer says "Aktualizace nedoběhla.
  Zkuste to znovu." in the line, and its button tries again. Where Composio is off,
  not installed, signed out, elsewhere on PATH or already the build, there is no line;
  the cards and the other notices already say what is missing. Nor is there one where
  the CLI already removes an account without a prompt (`composio.disconnect`), as an
  earlier Lazurio build (`0.4.3-lazurio.1`) does: it has what the line promises, so
  only Settings → Tools offers its update (F42, note of 2026-10-19). `lazurio integrations
  list` says in one line that the user updates Composio in Settings → Tools, and
  that an agent does not do it unless the user asks (decision 0161, F17).
- **Integrace** reads the richer list: names and removal by id
  ([Account names](#account-names-and-composios-dashboard)), and "Odpojit" appears by
  itself, since the build has `--yes`.

### The Composio organization of an Environment

Decision F42, addendum of 2026-10-13 and its note of 2026-10-17. Each user has one
Composio account. In it they have one organization of their own for each Lazurio
Organization, named as the Organization is, with nobody else in it, and the default
one Composio made when they signed up.

How the user's account maps to Environments (what the figure of the sign-in
dialog and Apps → Integrace drew until 2026-10-17; the screens now show only the
step left to do):

| In the user's Composio account | Used by |
| --- | --- |
| `ExampleCompany`, the Organization "Example Company" named as Composio accepts it | that Organization's Environments |
| one organization for each other Organization, named as it is | that Organization's Environments |
| the default organization (made at the sign-up, so the account's oldest) | the user's personal Environment |

Nobody else is invited to these organizations and no key is shared: the user
signs in to Composio with their own account, and Lazurio switches the CLI to the
right organization.

A **Team Environment** (the tools reading's `sharedEnvironment`, the shell
document's kind `team`) is signed in with the Team's Composio account, not anyone's
personal one (F42, note of 2026-10-19; root decision 0162, addendum of 2026-10-17: an
Environment of the same Organization with other credentials signs in with a separate
Composio account). In that account, too, the organization carries the Organization's
name, and every rule below holds as it is. The Launchpad says so there and nowhere
else: the Composio row of Settings → Tools and its sign-in dialog name the Team's
Composio account, Apps → Integrace's notice about a missing or doubled organization
names the Team's account instead of "your Composio account", and Integrace's "?"
plays `integrations-composio-team`. Lazurio does not check which account is signed
in: a Team's account is an ordinary Composio account.

- **The rule** (`composioOrganizationRule`): an Environment whose Machine binding
  names an owning Organization works in the organization of that Organization's
  display name (`organization.display_name` of its manifest, as the Folder's
  catalog reads it); `unverified` where that name cannot be read, never the
  user's choice. The owning Organization is the one Organization settings
  select (F45, `selectCatalogOrganization` with the binding's owner): its
  manifest slug compared whatever the case, else its directory name. Machines
  hands the owner over in lower case (`example`) while a manifest keeps its
  capitals (`Example`). A GitHub login alone selects nothing, so Composio and
  the Organization's settings, which say whether Composio is allowed, never
  disagree on the owner. Missing or ambiguous is `unverified` (fixed on
  2026-10-13 after rc.65, whose exact comparison left every Environment of an
  Organization with capitals in its slug `unverified`). A personal Environment
  (a Machine binding whose owner is a person) works in the account's default
  organization, the one Composio made at the sign-up (F42, addendum of 2026-10-26):
  Composio marks none as the default and lists the newest first, so the rule takes
  the oldest by the `created_at` Lazurio's build prints from `0.4.3-lazurio.3` on
  (`defaultComposioOrganization`). Where the CLI does not date every organization,
  two are equally old, or `orgs list` printed a full page of 50 (the newest first,
  which may leave out the oldest), it is not guessed: the user's choice stands, as on a
  computer, where the sign-in dialog offers it among several. A name matches by its letters and digits alone
  (`organizationKey`, note of 2026-10-17, evening): its case, diacritics,
  spaces, punctuation and underscores do not count, so every name Composio
  allows for the Organization matches it ("Human and Machine",
  `HumanAndMachine`, `human_and_machine` and `humanandmachine` are one name).
  The user creates it as Composio accepts names, only letters, digits and
  underscores, starting with a letter: the display name's words in CamelCase
  without diacritics (`composioOrganizationName`: "Lazurio Example
  Organization" is `LazurioExampleOrganization`), with `Org` before one that
  would start with a digit, which is then compared in that form too. A
  display name that gives no such name is `unverified`. Composio stores the
  name in lower case: its create form says "Will be created as
  lazurioexampleorganization", and its dashboard, addresses and `orgs list`
  name the organization so (the end-to-end test of 2026-10-19). The dialog
  offers the readable CamelCase form, which Composio accepts and lowercases;
  the match ignores case, so both are the Organization's.
- **The verdict** (`composioOrganizationVerdict`), over `orgs list`: `matches`
  where the one organization of that name is current; `elsewhere` where it
  exists and another is current; `missing` where the account has none;
  `ambiguous` where it has more than one, and none is guessed. For a personal
  Environment `matches` or `elsewhere` for the default organization, and
  `chosen` where it cannot be told.
- **Brought current** (`convergeComposioOrganization`): the reading (only where
  Composio is installed, signed in, on and allowed), and the sign-in dialog of
  Settings → Tools after a sign-in, make an `elsewhere` organization current
  with `orgs switch`, journaled as `composio-organization` with its outcome and
  nothing else (`lazurio integrations list` writes the line on stderr). Every
  link and every removal asks it live first (`inOwnOrganization`), never the
  cached reading: it switches back where another organization was chosen, goes
  to the current one where the account has none of the name or several, and
  refuses with `composio-organization` where the organization cannot be told.
  On a personal Environment it brings the default organization current the same
  way, so the sign-in dialog shows no choice there. A user's choice is never
  changed on a computer, nor where the default organization cannot be told.
- **Missing or there more than once** (Matěj's decision of 2026-10-13):
  Composio works in the user's current organization, its accounts count and
  links and removals go there; Apps → Integrace says what to do with a link to
  Composio's dashboard, and `lazurio integrations list` tells agents. The next
  reading after the user created it makes it current. Meanwhile Apps →
  Integrace waits as the sign-in dialog does (F42's note of 2026-10-19,
  `composioOrganizationWaits`): while it is shown it reads
  `/api/tools/composio/organizations` again at the dialog's pace
  (`composioPollDelay`, `composioPollNext`: after 4 s, then half as long again,
  at most every 30 s, not while the page is hidden, at once when it shows
  again), and the Integrace (`?refresh=1`) once the verdict changed
  (`composioOrganizationChanged`). Its line ends as the dialog's waiting line,
  "Až ji založíte, Lazurio bude pokračovat samo." ("Až ji přejmenujete, …"
  where there are two), and names no button.
- **Where its organization cannot be told** (`unverified`, or an `elsewhere`
  organization that could not be made current), the Composio source reads
  `organization`: none of its accounts is listed, and a link or a removal is
  refused (`409 composio-organization`) with nothing written. The reading's
  `composio.organization` is `{name, state}` on an Organization's Environment
  (the name null where it is `unverified`), `{name, state, default: true}` on a
  personal Environment (the name as Composio gives it, `matches` or `elsewhere`),
  null elsewhere.
- **Creating one** is the user's, in Composio's dashboard: neither its CLI nor
  its documented API creates or renames an organization (the API lists them, the
  CLI lists and switches). The sign-in dialog and Apps → Integrace find it by
  name by themselves afterwards.
- **No stale verdict** (the end-to-end test of 2026-10-19): an answer of
  `/api/tools/composio/organizations` that finds the organization or makes it
  current, and a choice of the user's (`/api/tools/composio/organization`),
  drop the reading the Launchpad keeps for a minute, so the next one reads
  again; and the page reads the Integrace again whenever a tool's sign-in
  changes, Composio's organization included (`toolSignInsKey`). Before, the
  dialog said "Composio je připojené" while Apps → Integrace, read before, still
  said the organization was missing.
- **The sign-in dialog** of Settings → Tools (note of 2026-10-17) shows, after the
  sign-in, only what is left: where the organization is missing, the
  Organization's name as Composio accepts it with "Kopírovat", a drawing of the
  path in Composio's dashboard ("FOR YOU" (1), the user's own card at the
  bottom of the sidebar, their name and current organization (2), "Organization"
  on top of the menu it opens (3), "Create Org" in the list that row opens (4),
  then the page it opens, where the name is typed into "Organization name" and
  "Create organization" clicked (5, the number the dialog's name box carries); a
  loop of 16.5 s; under reduced motion the menu and the list open with places 1
  to 4; `composioScreen` in `src/launchpad/composio-scene.ts` holds Composio's
  labels, matched to the Organization Admin's screenshots and, for the menu, to
  the end-to-end test's of 2026-10-19) and "Otevřít Composio" to the dashboard's
  root; where there are two of the name, rename the extra one. Apps → Integrace
  and `lazurio integrations list` name the organization in the same form. It
  reads the organizations again by itself (after 4 s, growing to every 30 s,
  paused while the page is hidden and at once when it shows again) until it is
  connected, then says "Composio je připojené" with the account and the
  organization current after the switch, and "Vybrat aplikace" to Apps → Integrace.
- **Začínáme** (F42's note of 2026-10-19): its Composio row reads
  `/api/tools/composio/organizations` each time it is shown, and again when
  Composio's sign-in changes meanwhile (`composioFact`). Signed in, but with the
  organization missing, there twice, not made current or the Organization's name
  unreadable, the row says "Nedokončeno" with "Dokončit", which opens the sign-in
  dialog at the step left in Composio (`openComposioOrganization`); where the
  user chooses, the sign-in says it ("Připojeno"). Until the first answer the
  row says "Ověřuji…" without an action, and where the reading failed
  "Nepodařilo se ověřit" with "Zkontrolovat", which opens the same dialog: the
  sign-in alone never says "Připojeno" (#1423). When the dialog reads that
  Composio is connected, Začínáme reads the verdict again and Apps → Integrace,
  where it still says the organization is missing or there twice, reads the
  Integrace again at once, so the three places say the same (`composioConnected`,
  `composioSettled`).
  Where the Launchpad holds Composio's sign-in because this Organization's
  Composio organization cannot be told yet (Tools' `held`: the Organization
  not in the Folder, `organization-absent`, or its name unreadable,
  `organization-unreadable`), the row says "Čeká na Organizaci" without an
  action, signed in or not, and a line says what comes first instead of
  "Nedokončeno" with "Dokončit". When the Organization's download in Začínáme
  finishes, the page reads the tools again by itself (`organizationArrived`),
  so the row offers the sign-in without a reload.
  Settings → Tools keeps "Připojeno jako <account> (<current organization>)":
  the sign-in itself is done.

### Account names and Composio's dashboard

Decision F42, addenda of 2026-10-11 (#312) and (3) of 2026-10-13. An account's
**label** is its name: Composio's alias, else the provider's identity Lazurio's build
of the CLI prints (`display_name`: a mail address, a login), or the name Executor
gives a direct account (the name given when connecting, or the account the provider
names). Without one the row says "Účet bez názvu" ("Unnamed account") and a
sentence "účet bez názvu"; a working Composio account without one adds "Pojmenujete
ho v Composiu: ⋯ → Spravovat v Composiu", since Lazurio cannot rename an account
(point 3 of the addendum of 2026-10-11), and the connect form of a Composio app
asks for a name that tells the accounts apart, such as the account's e-mail (#1425).
A word id is a selector, never shown as a name.

- Lazurio's build prints every account's alias and its id: where every entry of
  `connections list` carries an id, the list names every account and no lookup
  below runs. An id is taken only as a plain selector (`^[A-Za-z0-9_-]{1,128}$`) and
  any other refuses the list, as an alias that is not a plain label does; a
  `display_name` is taken only as trimmed plain text of at most 200 characters
  without control or bidirectional characters, and any other is left out without
  refusing the list.
- Composio's own `connections list` leaves out the alias of a toolkit's only
  account. Where that account is active and has no alias there, the reading asks
  `link <toolkit> --list` (`nameComposioAccounts`): once per such toolkit and for no other, at
  most two at a time for all readings of the Launchpad together (each `composio`
  process takes about 200 MB), each call started only within one Composio budget
  (15 s) and bounded by it, so naming adds at most two budgets to a reading and
  nothing where no account needs it.
- The Launchpad keeps a name it read for half an hour by toolkit and word id
  (`createComposioNames`, `composioNamesFreshMs`), beyond the reading's minute, so
  a page opened again runs no `link --list` once the names are known.
  "Zkontrolovat připojení" (`?refresh=1`) reads every name again, by a reading
  of its own that never adopts an older reading or lookup still running;
  connecting, signing in again or disconnecting an account of a toolkit here
  reads that toolkit's again. A lookup that was running when its names were
  forgotten keeps nothing (`ComposioNames.since`: an answer is kept only while
  the generations of forgetting, all names' and its toolkit's, are unchanged). A
  failure, an unclear answer and an account without a word id are never kept.
  `lazurio integrations list`, a process of its own, reads the names each time.
- The alias is taken only where `--list` lists exactly one active account and,
  where both lists name a word id, the same one. Any other answer, a failure or a
  timeout leaves the account unnamed. An account that is not active stays unnamed
  too: `--list` lists only active accounts.
- Each Composio account's `manage` is the page where the user sees and changes
  it: the app's page in their Composio organization,
  `https://dashboard.composio.dev/<organization name>/~/connect/apps/<toolkit>`
  (the name an encoded path segment, the path the CLI builds when it links an
  account, without its `?open=true`, which would connect another account).
  Composio's dashboard has no page of one account. The organization is
  `current_org_name` of the sign-in probe; where it is not known, the link is
  `https://dashboard.composio.dev/~/org/connect/apps/<toolkit>`, the user's
  current organization through `~/org/`, a shortcut inferred from the links in
  Composio's documentation. A visitor not signed in to Composio signs in there
  first. An Executor account has none (`null`).
- The page shows a "⋯" menu on each Composio account: "Spravovat v Composiu"
  opens `manage` in a new tab of the user's browser, and "Odpojit" is there
  rather than in the row, where the CLI removes an account without a prompt
  (`composio.disconnect`). "Přihlásit znovu" stays in the row of an expired
  account; an Executor account keeps "Odpojit" in its row and has no menu.
- "Odpojit" asks once, then the confirmation closes and the account's row says
  "Odpojuji…" ("Disconnecting…") with a spinner, dimmed, its "⋯" and "Odpojit"
  waiting, until a successful reading no longer lists it (decision F42, addendum
  (b) of 2026-10-14; `Removal`, `removalsRead`, `integrations-view.ts`). Removing a
  Composio account and reading the page again take a few seconds. A reading that
  fails or still lists the account keeps the row waiting and the page reads again
  after 1.5 s, at most twice; a reading whose source of the account's path
  (`sources.composio` or `sources.executor`) was not read leaves that source's
  accounts out and counts as one that still lists it. Then a reading that still lists it draws the row as it
  is with "Odpojeno, ale ještě se tu ukazuje. Za chvíli zkontrolujte připojení.",
  and a failing one leaves it waiting under "Integrace se nepodařilo načíst." until
  a reading succeeds. A removal that fails brings the row back with why ("Účet se
  nepodařilo odpojit.", or what the route's refusal means) in place of its line,
  until the next successful reading or another attempt. A custom server's "Odebrat" keeps its confirmation open until it is
  done, as before.
- No rename: it needs a project API key, and the CLI has no rename. The provider's
  identity (`state.val.displayName`) is printed only by Lazurio's build; Composio's
  own CLI strips it from every output.

### Composio's own Apps ("Aplikace v Composiu")

Decision F42, addendum of 2026-10-14. Lazurio's catalog does not list every app
Composio offers (Wispr Flow's MCP, for example), and Composio's dashboard connects
them well. So the page leads there:

- The reading's `composio.apps` is the Apps section of the Composio organization
  this Environment works in, built by the server like an account's `manage`
  (`composioAppsUrl`): `https://dashboard.composio.dev/<organization name>/~/connect/apps`,
  the name an encoded path segment, or `https://dashboard.composio.dev/~/org/connect/apps`
  where the organization is not known. It is there only where Composio's accounts
  count here: allowed, installed, signed in, on for agents, and its source read
  (`ok`). It is `null` otherwise: not allowed, signed out, unreadable, or working
  in no organization that can be told (`organization`). The page takes only a link
  to Composio's dashboard.
- The page shows it twice, only where it is not `null`. "Aplikace v Composiu ↗"
  ("Apps in Composio") stands in the page's top right corner beside "Jak to
  funguje", on every tab, and shows only its icon below 768 px. "Aplikaci tu
  nenajdete? Připojte ji v Composiu ↗" is at the foot of Vše, and inside the empty
  line of a search there that found nothing. Both open a new tab of the user's
  own browser. Where it is `null`, nothing is shown; the cards and the notices
  already say why.
- Coming back reads again once (`composioTrip`, `integrations-view.ts`). After one
  of these links was used and the page lost the user (the tab hidden or the
  window blurred), their return (focus, or the tab visible again) reads the
  Integrace as "Zkontrolovat připojení" does (`?refresh=1`). The return reads only
  once and only while the page is shown, and there is no polling. A link opened in
  the background never took the user away, so the page reads only once they do
  leave and come back.
- An account of a toolkit the catalog does not know is listed as an app of its own
  (`catalog: false`, its id the toolkit). It is named from the slug alone
  (`toolkitName`: words split at `_` and `-`, each capitalised, so `wispr_flow` is
  "Wispr Flow"); nothing is asked for its name. Its card says "Z Composia." (until
  F36's addendum of 2026-10-16 also "mimo katalog Lazuria", a word of the people who
  build it) and stands under Připojené once an account is active.
  `lazurio integrations list` names it as `Wispr Flow (wispr_flow)` and, where
  `composio.apps` is set, adds where the user connects an app the catalog does
  not list.

## The Microsoft 365 company app

Decision F42, addendum (c) of 2026-10-14; root decision 0162, addendum of
2026-10-14; plan DEV-6626 task 685. The Organization registers one single-tenant
app in its own Microsoft tenant, a public client without a secret, and consents to
its delegated Graph permissions once for everyone (what the Platform needs of that
app is this section: the tenant, the client, the delegated scopes of the table below
and the callbacks). Users then connect their Microsoft
accounts directly through their Environment's Executor; their tokens stay there.

The rules, in one breath: "Připojit" (or "Přidat účet") is one Microsoft sign-in,
and the account is connected and agents use it; several accounts side by side are
the user's choice; "Odpojit" disconnects one; nothing disconnects or expires on
Lazurio's side by itself.

- **The setting** (`settings.integrations.microsoft365`, Lazurio Core's contract):

  ```json
  "microsoft365": {
    "tenant_id": "00000000-0000-4000-8000-0000000000aa",
    "client_id": "00000000-0000-4000-8000-0000000000bb",
    "apps": ["outlook", "one_drive", "share_point"],
    "callbacks": [
      "https://launchpad.vm-01.contoso.lazurio.io/api/integrations/oauth/callback"
    ]
  }
  ```

  Lowercase GUIDs, a non-empty subset of the four apps (`outlook`, `one_drive`,
  `share_point`, and since F42's addendum of 2026-12-10 `microsoft_teams`),
  and the Launchpad callbacks registered at Microsoft, possibly none, at most 255
  (Entra's 256 with the localhost one), each exactly
  `https://launchpad.<machine>.<github-org-login>.lazurio.io/api/integrations/oauth/callback`:
  any other host would receive the authorization response. Closed: no other key,
  so never a `client_secret`. Each leaf is one report item
  (`integrations.microsoft365.tenant_id`, …). `send_mail` (optional boolean) turns
  sending of approved mail on; `write_sites` (optional boolean) turns writing the
  items of existing SharePoint lists on.
- **One integration, built from pinned specs.** Once the Folder recorded the
  setting (F45), the Launchpad applies it to Executor: ONE OpenAPI integration
  `m365` and one manual client `microsoft365` of the Environment. `apps` chooses
  the parts that go in:

  | App | Parts (Executor's curated Graph specs) | Delegated scopes beyond `openid profile email offline_access User.Read` |
  | --- | --- | --- |
  | Outlook (`outlook`) | mail, calendar | `Mail.ReadWrite`, `Calendars.ReadWrite`; `Mail.Send` where `send_mail` is on |
  | OneDrive (`one_drive`) | files | `Files.ReadWrite.All` |
  | SharePoint (`share_point`) | files, sites (walking a library's folders needs the files' drive items) | `Files.ReadWrite.All`, `Sites.Read.All`; `Sites.ReadWrite.All` in its place where `write_sites` is on |
  | Teams (`microsoft_teams`) | channels, chats, meetings | `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `ChannelMessage.Read.All`, `Chat.Read`, `OnlineMeetings.Read`, `OnlineMeetingTranscript.Read.All` |

  The parts are pinned by the commit of their public source,
  `UsefulSoftwareCo/integrations`
  (`public/specs/microsoft-graph/{mail,calendar,files,sites,teams-channels,teams-chat,meetings-calls}.json`),
  with the SHA-256 of each in `src/integrations/microsoft365.ts`. The Launchpad
  downloads them, refuses any whose bytes differ (`spec-mismatch`), keeps of a part
  that lists its operations only those (sites, Teams' three), merges their paths
  operation by operation and their components (an operation or component several
  parts define identically kept once, any other overlap `spec-conflict`), replaces
  their own security schemes with one of the union of the scopes, and gives
  Executor the document as a blob (Outlook, OneDrive and SharePoint: 12.8 million
  characters and 2,731 paths, or 2,737 with sending; with Teams, sending and
  writing: 12.9 million characters and 2,755 paths, under Executor's 32 MiB). The integration's description names the document's id, so applying
  again downloads nothing while it matches; other apps rebuild it in place. The
  auth template names the tenant (never `common`) and the union of the scopes.
  Never `MailboxSettings.ReadWrite` or `Mail.Send.Shared`. Applying never touches
  an account.
- **Sending only a draft, only where it is on** (F42 addendum of 2026-11-17).
  The optional `send_mail` adds `Mail.Send` to Outlook's mail part, which the
  tenant's admin consents to. The document never carries the operations that
  send at once (`sendMail`, a message's `reply`, `replyAll`, `forward`), and a
  draft's `…/messages/{message-id}/send` only where `send_mail` is on, so an
  agent can send only a draft that lies in the person's mailbox. When it may
  send, and that a text the person approved goes out unchanged, is the rule
  „Zprávy lidem“ of `manual/working-here.md` (decision F14, 2026-12-24). The trimmed document checks only the
  operation, not the draft's text, and is not a barrier against an agent that
  reads the connection's token. Microsoft's delegated scopes are
  additive: once the tenant consented to `Mail.Send`, tokens carry it whether
  or not Lazurio asks, so the document, not the requested scopes, decides
  what Executor can send.
- **Lists read, their items written only where it is on** (F42 addendum of
  2026-12-10). The sites part keeps every read (`GET`) of `sites.json` and no
  other operation, and the files part keeps the reads of a library's or a shared
  item's list (`/drives/{drive-id}/list…`, `/shares/{sharedDriveItem-id}/list…`)
  and none of their writes. So no list, column, item, list permission or list
  sharing link is changed through the document whatever the tenant consented to;
  files are still written, deleted and shared through `/drives/{drive-id}/items/…`
  and `/me/drive/…` as `Files.ReadWrite.All` allows. The optional `write_sites`
  asks for `Sites.ReadWrite.All` in place of `Sites.Read.All` and adds three
  operations: `POST /sites/{site-id}/lists/{list-id}/items`, `PATCH
  …/items/{listItem-id}` and `PATCH …/items/{listItem-id}/fields`. A test over the
  seven pinned specs checks that these three are the only writes on a list path
  in the whole document, and none without `write_sites`. Never deleting a list
  item, `Sites.Manage.All` or `Sites.FullControl.All`. It reaches the lists of
  every site the signed-in person may write to. A change of a shared list is a
  Publication in the Folder's rules.
- **Teams, read only** (F42 addendum of 2026-12-10). `microsoft_teams` adds three
  parts, each the listed reads of its curated spec: the person's teams
  (`/me/joinedTeams`, `/teams/{team-id}`), their channels (`…/channels`,
  `…/allChannels`) and channel messages with their replies; the person's chats
  (`/me/chats`, `/chats/{chat-id}`) and their messages; a meeting by its join URL
  (`GET /me/onlineMeetings` with `$filter=JoinWebUrl eq '…'`), its transcripts and a
  transcript's content. No operation sends, changes or deletes a message, creates
  a chat or reads a recording; a message for Teams is prepared by the agent and
  sent by the person. `ChannelMessage.Read.All` and
  `OnlineMeetingTranscript.Read.All` always need the tenant admin's consent. A
  transcript exists only where the tenant's meeting policy allows transcription
  and it ran; Microsoft's documentation says the organizer and invited attendees
  read it (not yet verified on a real tenant); the tenant can turn
  Graph's access to transcripts off (`403 GraphAccessToTranscriptsDisabled`), and
  without speaker attribution the default `text/vtt` content answers `403
  SpeakerAttributionNotAllowed` (the other format needs an `Accept` header the
  document does not offer). The company app's card stands for Teams too where
  `microsoft_teams` is on; elsewhere Teams' own card stays.
- **Order of turning them on.** The release that knows `microsoft_teams` and
  `write_sites` comes first; an older reader refuses the whole `settings` section
  that names them (as with `send_mail`). Then the tenant's admin consents to the
  whole new list of scopes at once (a new tenant-wide consent may revoke the scopes
  of an earlier one), and only then the Organization turns Teams or writing on.
  Turned on before the consent, a sign-in asks for a scope the tenant did not
  consent to and fails (`AADSTS65001`) until the admin adds it. Accounts already
  connected keep their connection; once the tenant consented, Microsoft's tokens
  carry the new scopes from their next refresh.
- **One sign-in, every app.** Executor 1.6.10 takes a sign-in's scopes from the
  integration's auth template and keeps one token pair per connection, which every
  operation of the integration uses: one Microsoft sign-in connects mail, calendar,
  files and sites at once. "Připojit" and "Přidat účet" start `POST
  /api/oauth/start` with the manual client and `newConnection` (another account gets
  a free name: `default`, `default2`, …), never an `identityLabel` of Lazurio's, so
  the ID token names the account (its email, else its user name); "Přihlásit znovu"
  signs an expired account in again under its own name.
- **Where the user signs in.** Where `callbacks` lists this Launchpad's own
  callback, the sign-in returns to it in a window of the user's own browser.
  Otherwise it returns to Executor's callback on localhost
  (`http://localhost:4789/api/oauth/callback`; the tenant's admin registers
  `http://localhost/api/oauth/callback` once, Entra ignores a localhost address's
  port but matches its path) in the [Environment browser](environment-browser.md). That browser is the
  agents' too, so once such a sign-in ends (connected or not) the Launchpad clears
  Microsoft's sign-in origins there (`login.microsoftonline.com`,
  `login.microsoft.com`, `login.live.com`) through a hidden blank page's DevTools
  session. It also removes cookies across `microsoftonline.com`, on the other
  two login hosts and their subdomains, and domain cookies shared with those
  hosts by `.microsoft.com` and `.live.com`. It reads the cookie list again to
  verify that none remain in scope. Failed cleanup or verification writes
  `microsoft-sign-in-cleanup-failed` to the error journal without cookie data.
  Other web apps such as Outlook and SharePoint keep their own cookies.
  Executor connections stay in place.
- **The card.** Where the setting is recorded, on every Environment of the
  Organization (work, Team or Automated), one card "Microsoft 365" stands in place of
  Outlook, OneDrive and SharePoint (a search for any of them, or for Microsoft,
  finds it), with "Připojit", then "Přidat účet", and "Odpojit" on each account. Its
  accounts are the connections of `m365`, named by their Microsoft account. Without
  the setting, the three cards stay as they are, with Composio where it is allowed;
  accounts left from before the setting went keep the card, so "Odpojit" still
  reaches them.
  A personal Environment and the user's own computer have no company app.
- **Handing an Environment over.** Nothing disconnects by itself. Whoever hands an
  Environment over, or receives one, disconnects in Apps → Integrace the accounts
  that should no longer be used there.
- **What it allows, and the off switch.** `Calendars.ReadWrite` sends invitations
  and cancellations; `Files.ReadWrite.All` deletes files and creates sharing links;
  Executor holds such writes for the agent's approval, a rule agents follow, not a
  barrier. What agents read goes to their AI model provider. The Lazurio setting
  only offers the company app; Entra is the company's off switch (block the account,
  revoke its sessions, disable the app or remove its consent).
- **IT consent.** The tenant's admin consents once, for everyone. A sign-in that
  says administrator approval is required (`AADSTS65001`, `AADSTS90094`) means the
  tenant lacks consent to a scope this release asks for; the tenant's admin
  adds it, and the user connects again.

## ChatGPT apps ("Aplikace z ChatGPT")

Decision F42's addendum of 2026-10-27. Codex gives agents every app, plugin and
connector of the signed-in ChatGPT account as the MCP server `codex_apps`. They are a
way to an app beside the Integrace, so they are off unless someone allowed them:

| Environment | Who decides | Where | Absent |
| --- | --- | --- | --- |
| An Organization's (work, Team, Automated) | the Organization Admin | `settings.integrations.chatgpt_apps.allowed` in the Organization's manifest, edited in the Dashboard, delivered and recorded in the Folder by F45 | off |
| Personal, and the person's own computer | the person | `chatgptAppsAllowed` in `.lazurio/preferences.json`, the switch at the foot of Apps → Integrace → Vše, `lazurio integrations chatgpt-apps allow\|disallow` | off |

Where they are not allowed, Lazurio writes `[apps._default] enabled = false` and
`[features] tool_suggest = false`, each with its marker, into the operator's
`$CODEX_HOME/config.toml` and nothing else; where they are allowed again it takes its
own lines back. It does so only on a Remote Environment,
where it sets Executor up too: at the Launchpad's start, after the Organization's
settings changed the Folder, after the person's switch, and on `lazurio integrations
chatgpt-apps apply`. The person's own computer is never changed. Doctor's check
`chatgpt-apps` reads the same file.

| Codex's configuration | Not allowed | Allowed |
| --- | --- | --- |
| No `apps._default` (no `features`) | Lazurio's table appended | unchanged |
| `[apps._default]` without `enabled`, or with `enabled = true` (the same for `[features]` and `tool_suggest`) | Lazurio's marked line (the person's line kept beside it) | the person's line back, Lazurio's table gone |
| `enabled = false` (`tool_suggest = false`) by the person, or `features.apps = false` | unchanged | unchanged |
| `[apps.<id>] enabled = true` | unchanged, reported as an exception | unchanged |
| `apps._default` or `features` dotted or inline, a link, a file that does not parse | unchanged, reported | unchanged |

What `[apps._default] enabled = false` removes (Codex 0.164.0, read 2026-10-27):
every app of the account and OpenAI's own ones in `codex_apps` (Plugin Management,
Sites, ChatGPT Space, Search Service, Safety Settings, Hotline, Pets).
`[features] tool_suggest = false` removes Codex's `<recommended_plugins>` block in the
prompt and its suggestions of plugins and connectors to install. Not removed: web
search (`web_search`) and MCP servers (Executor's). The Folder also forbids searching,
suggesting and connecting plugins.

The reading (`GET /api/integrations`, `lazurio integrations list --json`) has
`chatgptApps: {allowed, source: "organization" | "person", set, codex: "on" | "off" |
"unreadable" | "absent" | null, exceptions}`; `codex` is `on` where either key is on,
null where Lazurio does not keep Codex. The settings report names
`integrations.chatgpt_apps.allowed` only where the Organization governs it now or
governed before (F45). The page says who decides at the foot of Vše, with the switch only where
the person decides, and warns where they are not allowed and Codex still has them.
`lazurio integrations chatgpt-apps [--json]` prints the policy and Codex's state.

| Part | Where |
| --- | --- |
| The setting | `src/organizations/organization-settings.ts` |
| The policy | `src/integrations/policy.ts` (the shape), `src/organization-settings/governance.ts` (`chatgptAppsPolicyOf`) |
| The person's preference | `src/folder/state.ts`, `src/folder/change-profile.ts` (`planChatgptAppsChange`), `src/folder/update-profile.ts` |
| Codex's configuration | `src/tools/codex-apps.ts` |
| The use case | `src/integrations/chatgpt-apps.ts` |
| Doctor | `src/doctor/doctor.ts` (`chatgptAppsCheck`) |

## The reading: `GET /api/integrations` and `lazurio integrations list`

Both answer the same document (`IntegrationsOverview`, `src/integrations/model.ts`):
the Folder's language and scope, the Integrace page address where a browser
reaches the Launchpad (`page`, null on a workstation), Composio's policy,
readiness, whether its CLI removes an account here (`disconnect`), whether the
page offers its update (`update`: [Lazurio's build](#lazurios-build-of-the-cli)) and its
Apps in Composio's dashboard (`apps`: [Composio's own Apps](#composios-own-apps-aplikace-v-composiu)), each
source's state (`ok`, `unavailable`, `absent` for an Environment
without Executor, `unreadable`, `signed-out`, `off` for a Composio signed in whose
"Používají agenti" is off, `not-allowed`), the tools for one app that are connected, every catalog app with
its path, `connected`, its accounts (path, the selector that disconnects it: Executor's
connection id, Composio's id where its list gives one, else its word id; its
`label`, state, spare, and `manage`, a Composio account's page in Composio's
dashboard: [Account names](#account-names-and-composios-dashboard)) and its card link (`<origin>/integrations/app/<id>`, which
lists and focuses that card even where nothing connects the app here), the
accounts of Composio toolkits the catalog does not know (named from the toolkit),
and the custom MCP
servers (address without userinfo or query, which may carry a key; a command
server's line is not shown; `lasting` for an Organization's Application:
[above](#custom-mcp-servers-vlastní)). A source that cannot be read is said so and never
taken for "nothing connected"; only a Folder that cannot be read fails the route
(500).

**Unknown is not "not connected"** (decision F42, addendum of 2026-10-27). An
app's `connected` is `true` through its tool or a working account on its path,
`false` only where every source that could connect it here was read, and `null`
where one was not, with the reason in `unknown`: the first such source in the
agents' order whose tool, or whose account on a way the path rule would take,
could connect the app. `tools-unreadable` (or `tools-unavailable`): a tool made
for the app that counts here (gogcli only on a personal Environment), where the
tools or that tool's sign-in could not be read; `executor-unavailable`,
`executor-unreadable`: Executor did not answer or its answer was not understood;
`composio-unreadable`: Composio's sign-in, accounts or organizations could not
be read; `composio-unverified`: this Environment's
Composio organization could not be told; `composio-elsewhere`: it could not be
made current. A state that settles it is never unknown: Executor `absent`,
Composio not installed (`unavailable`), `signed-out`, `off` or `not-allowed`,
since nothing connects through that source here. A sign-in probe that could not
tell (it timed out, or its answer was not understood) settles nothing: it is a
source not read, never a sign-out. Nothing of an unverified
Composio is used or listed (its accounts stay out, a link and a removal are
refused as before): only the reporting changes. The page draws such a card with
"Nelze teď ověřit" ("Can't verify right now") in place of "Připojeno" and keeps
its action; Připojené does not count it, and where it lists nothing while some
app is unknown it says "Připojené aplikace teď nelze ověřit." instead of
"Zatím žádné připojené aplikace." `lazurio integrations list` without `--json`
counts the unknown apps by reason under "Not verified now" and never says
"Connected: none." while one is unknown.

**What a reading runs.** Agents run `lazurio integrations list` all the time, so a
reading asks only for what its answer uses (`src/integrations/tools-source.ts`): where
each tool is, the sign-in of the tools for one app that agents use here, Composio's
sign-in, and Composio's version, for the notice of its update. It does not ask for the
other tools' versions, nor prove that gh reaches GitHub over SSH: Settings → Tools,
`lazurio doctor` and `lazurio tools list --sign-in` do. Composio is read as soon as its
own sign-in is known, while the other tools may still answer. All processes of one
reading, the tools' and Composio's together, are at most three at a time
(`toolsReadAtOnce`), and a command's time limit starts when it gets its place.

**The Composio organization during `lazurio update`.** The rule of an
Organization's Environment reads the Folder's catalog for its Organization's
name. `lazurio update` fast-forwards the Organization's root meanwhile (the
Folder's rules start it in the background at the beginning of work), and a
reading in the middle of the write finds the root's documents changing, missing
or half written: the catalog isolates the root (`organization-changed`, or
another reason) or its reader throws, the owner is not found and the rule was
`unverified`. The catalog's readers take no lock (the content lock is held for
the whole synchronization, network included, and only one content operation
takes it), so the rule reads again: where the reading failed, or where the owner
was not found while an Organization of the Folder could not be read, it waits
`ownerRereadMs` (1 s) and reads again, at most `ownerRereads` (2) times. A
Folder whose Organizations were all read, or where two readable ones answer the
owner, is `unverified` at once. The tools' sign-in probes and Composio reach the network, so the Launchpad
keeps its last reading for a minute and reads again on "Zkontrolovat připojení"
(`?refresh=1`) and after every change: a connect or a removal, a change of the
tools in Settings → Tools (`/api/tools/update`) and a sign-in of a tool that ends
signed in (decision F42, note of 2026-10-19).

**Right after Composio's sign-in** (decision F42, note of 2026-10-19). A
sign-in switches Composio's "Používají agenti" on only after the reading it
caused, so the page reads the Integrace again not only when a tool's sign-in
changes but also when a tool is installed or switched on or off for agents
(`toolStatesKey`; the panel's `toolsRead`). A card whose path still asks for
Composio's sign-in reads the tools live first (`signInComposio`, `composioSignIn`):
signed in, the user stays on Integrace, the Integrace are read again and the
card's form opens; only that read's own reading proving Composio signed out (or
not installed) makes Settings → Tools open Composio's sign-in. A read that failed,
was not a reading or was superseded never sends the user away: the card says
"Stav Composia se nepodařilo načíst. Zkuste to znovu." Signed in
but off for agents (`off`), a card says "Composio je připojené, ale agenti ho
nepoužívají: v Nástrojích má vypnuté „Používají agenti“." ("Composio is
connected, but agents don't use it: “Used by agents” is off in Tools.")
with "Otevřít Nástroje", which opens Settings → Tools at Composio's row with its
switch focused (`tools.reveal`, Matěj 2026-10-28), and a connect is refused as
`composio-signed-out` as before.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /api/integrations[?refresh=1]` | | the reading |
| `POST /api/integrations/connect` | `{app, name?, account?}` | `{kind: "authorize", session, url}` (a window of this browser), `{kind: "authorize", session, view}` (the Environment browser's tab), `{kind: "connected", app}`, or `409 {kind: "blocked", reason}`: `app-unknown`, `path-unavailable`, `composio-signed-out`, `composio-organization` (Composio works in no organization of this Environment's Organization's name), `name-required`, `name-taken`, `account-unknown`, `executor-unavailable`, `browser-unavailable`, `integration-conflict` (Executor holds the app's slug for another server), `still-failing` (Executor cannot use the account, read back after the attempt), `registration-refused` (the provider's authorization server refused to register Lazurio's client for every address it was offered, with `provider: {status?, error?}`: the HTTP status or the RFC 7591 error code Executor reports, never the provider's own text; the card names the app and gives that answer, and says that trying again will not help only for an established refusal (a 4xx other than 408, 425 or 429, or an OAuth error other than a temporary one); a 5xx, a timeout, a rate limit or no known answer asks the person to try again later, and the journal's `connect` line carries `providerStatus` and `providerError`, #1092), `connect-failed` (the journal's `connect` line carries Executor's status and error tag where known) |
| `POST /api/integrations/poll` | `{session}` | `pending`, `{kind: "connected", app}` or `{kind: "ended", reason: failed\|expired\|cancelled}`; 404 for an unknown session |
| `POST /api/integrations/cancel` | `{session}` | `{kind: "cancelled"}` only where this call ended a sign-in that still waited (an OAuth flow is cancelled in Executor too); a Composio sign-in is checked first as a poll does, and a sign-in that had already ended answers as a poll would (`{kind: "connected", app}` or `{kind: "ended", reason}`); where Composio's accounts cannot be read, nothing is cancelled and the answer is `503 {kind: "blocked", reason: "composio-unreadable"}`, since the sign-in may have connected; 404 for an unknown session. The page cancels a sign-in whose window of the person's own browser was closed and that still waits 10 s later (`followSignIn`, `signInClosedSettleMs`; the Environment browser's tab is no such window). Only a confirmed `cancelled` makes it say "Okno s přihlášením se zavřelo dřív, než se připojení dokončilo." with "Zkusit znovu"; a sign-in that ended meanwhile is said as it ended, and a cancel that failed keeps the sign-in followed and is tried again (#1424, Pablo's review of #1562) |
| `GET /api/integrations/oauth/callback?state=…&code=…` | | an authorization server's return in the user's own browser (a Remote Environment): `state`, `code`, `error`, `error_description`, `domain` and `site`, each once and at most 8 KiB, are handed to Executor's callback once, only for a sign-in started here for this address that still waits (anything else stays here); a page saying how it went, without a script, a link or anything of the return (200), or that the sign-in is no longer valid (400 where no sign-in here has the state) |
| `POST /api/integrations/disconnect` | `{app, path, account, confirm: true}` | `{kind: "disconnected"}`, `400 confirm-required` without `confirm: true`, or blocked `account-unknown`, `disconnect-unsupported`, `executor-unavailable`, `disconnect-failed`, `composio-organization` |
| `POST /api/integrations/custom/add` | STDIO `{type: "stdio", name, command, args: [string], env: [{name, value}], cwd?}`; Streamable HTTP `{type: "http", name, url, bearer?, headers: [{name, value}]}` | like connect; a remote server without keys that needs OAuth starts its sign-in; `400 {error: "invalid-server", problems}` for what the form refuses; when a step after Executor wrote the server fails (its sign-in cannot start: `registration-refused` where the authorization server refuses Lazurio's client for every address, else `connect-failed`; or its connection), the server is removed again (`added-unconnected` where it cannot be, `added-uncertain` where the write's outcome is not known) and the journal's `custom-add` line names the reason, the failed step, the answer's status and Executor's error tag, and `server: removed` or `kept` (#1345) |
| `GET /api/integrations/custom/server?id=<slug>` | | its edit form: `{kind: "custom-server", id, type, name, …}` with the command, the arguments and the working directory, or the address without userinfo or query, and its keys by name (`env`, `bearer`, `headers`), never a value; `409 account-unknown` for a catalog app's integration |
| `POST /api/integrations/custom/update` | `{id, …}` as the add, a stored key's `value` (and `bearer`) `null` to keep it | `{kind: "saved", app}`, or `authorize` when the server now signs in; `409` `type-fixed`, `account-unknown`, `executor-unavailable`, `connect-failed`; `400 keys-required` when a kept key must come again (another key changed, or the address did), refused before any probe; `400 invalid-server` for what the form refuses |
| `POST /api/integrations/custom/remove` | `{id, confirm: true}` | `{kind: "removed"}`; a catalog app's integration is never removed as custom |

All behind the admission of every route (the local token and same origin, or the
gateway's session); writes are POST with JSON bodies of exact keys, at most 16 KiB.
A connect takes the app's path from the reading, never from the page. A key (an
environment variable's value, the Bearer token, a header's value) goes only to
Executor, never back, never logged or journaled. The journal says
`{scope: "integrations", event, app, outcome, reason?}` and nothing else.

## The catalog

`src/integrations/catalog.json` (`lazurio.integrations-catalog.v1`) lists the apps
Lazurio offers, in the order of their use: 67 on 2026-10-09, 32 of them in one
click directly (31 by dynamic client registration, DeepWiki without sign-in), 6
whose official server needs the company's own app, 9 through the company app of
Google Workspace or Microsoft 365, 19 only through Composio, and WhatsApp only by
`wacli`. Every entry has its id (Composio's toolkit slug where that is a plain
name, the deep link's segment), names and one sentence in Czech and English, its
category, Composio's toolkit, the direct path (Executor's integration slug, the
MCP endpoint, how it signs in and when the probe verified it), its tool and the
date it was built. Executor's catalog is partly AI-generated, so a direct path is
written only where the probe of the official endpoint verified it; a company
app's API path only from Executor's own curated specs.

Since 2026-12-05 (decision 0162's amendment, F42's addendum of that day) a curated
entry may set how its server signs in where the probe cannot tell (`auth` in
`scripts/integrations-apps.ts`, checked by hand and dated in a comment):
`harness` for Figma, whose provider admits only the MCP clients of its own
catalog (Executor's registration gets 403; Claude Code's and Codex's succeed),
and `needs-app` for Dropbox (403 `registration_not_supported`; Composio reads and
writes its files) and WordPress.com, which refuses every dynamic registration. A `harness` app has no direct path: its card offers Composio where
it is allowed and says that the person's agent connects writing in Claude Code or
Codex, and where Composio is not allowed it says that the agent connects the app,
beside the step that asks for Composio; `lazurio integrations list --json` gives it a `harness` field with the
official MCP endpoint, and the Folder's manual tells agents how to add it on the
person's request. Catalog version 2.

### Refreshing it (maintainers)

1. Take the two public catalogs as they are cached on any Environment with both
   tools: `~/.composio/toolkits.json` (written by the Composio CLI when it fetches
   the catalog) and `~/.executor/cache/integrations.json` (Executor's copy of
   `https://integrations.sh/api.json`). Neither holds a secret.
2. Unpack simple-icons at the version of the last build:
   `npm pack simple-icons@16.34.0` and `tar xzf simple-icons-16.34.0.tgz`.
3. Add, change or remove apps in `scripts/integrations-apps.ts` (names, one
   sentence in both languages, category, Composio's toolkit, Executor's entry,
   the company app, the tool, the simple-icons slug).
4. Run, from the repository:
   `bun scripts/integrations-catalog.ts --composio <toolkits.json> --executor
   <integrations.json> --icons <package directory>`. It probes every official
   MCP endpoint (one MCP `initialize` without credentials, then the public OAuth
   metadata: dynamic client registration, a client ID metadata document, or an app
   to register), reports what it found on stderr and writes the catalog; a new
   version only when an entry changed beyond its dates. An entry that a catalog no
   longer backs fails the build: change the curation, never the output.
5. Review the diff (especially direct paths that appear or disappear), run
   `bun run check` and publish it by a pull request.

### Icons

The page asks no third party for a logo. An entry's icon is the SVG path and
colour of [simple-icons](https://simpleicons.org) (CC0-1.0, the version in its
`source`), bundled into the catalog; an icon simple-icons marks with a license of
its own is never taken, and an app without one shows its first letter. Brand
names and logos belong to their owners and only identify the app
([licensing](licensing.md)). The one mark from outside simple-icons in the
Launchpad is OpenAI's Blossom on Začínáme's "Přihlásit ChatGPT", bundled under
OpenAI's brand terms with the Organization Admin's approval of 2026-10-16
([licensing](licensing.md#bundled-third-party-assets)); Integrace takes none.

## The Folder

The generated Folder's AGENTS.md has a section Integrace after Tools: what an Integrace is, its three
paths, `lazurio integrations list --json`, the order tool → Executor → Composio,
never connecting one (the card's link where the Launchpad has an address, the page
named on a workstation), and a custom MCP server only on the user's explicit
instruction and always into Executor. The Folder's `manual/working-here.md` has the chapter
Integrace (with Executor's approvals, the IT consent of company apps and, on an
Organization's Environment, how agents use the Microsoft 365 Integrace `m365`:
several accounts possible, ask which when unclear, drafts only, folders by item id
with paging, readback with `webLink`),
the Folder's `manual/this-machine.md` points from its tools to it, and the Launchpad routing of
hosted Environments names the Integrace page instead of Composio's procedure. The
texts it retires: `composio link` for agents, "send the link the command returns",
"no cloud connector other than Composio", MCP servers set up per harness
(`claude mcp add`, `~/.codex/config.toml`). Template revision `base-instructions-39`;
the Microsoft 365 texts `base-instructions-53`. Since `base-instructions-83`
(decision F42, addendum of 2026-10-27) AGENTS.md and the chapter Integrace say
that `"connected": null` means the state could not be verified now, not that
the app is not connected: never say so to the user and do not switch to another
way because of it; read the list again in a moment or try the operation through
the app's path, but never Composio with an unverified organization
(`composio-unverified`, `composio-elsewhere`) until a reading verifies it; report
only a concrete failure with the tool and the account used. The exact order ("the
tool from Settings → Tools (`gh`, `wacli`, …)"), the line on ChatGPT's apps and
the two working rules on technical checks and "zapamatuj si" are
`base-instructions-84`.
