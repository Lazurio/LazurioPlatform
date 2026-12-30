# Links between T3 Code servers

The [Platform implementation](../src/t3-links/) includes Personal → Work
and Work → Team links. [Version 0.1.39](https://github.com/Lazurio/LazurioPlatform/releases/tag/v0.1.39)
includes the [Work → Team and lease changes](evidence/release-v0.1.39.md).
A release alone establishes neither a deployed edge nor a successful live trial.

Under [0157](decision-register.md#0157--entry-to-a-personal-environment-uses-the-same-gateway-with-a-narrow-exception-for-native-t3-pairing),
[0246](decision-register.md#0246--the-network-every-environment-in-one-tailnet-conglomerates-lazurios-personal-tailnet-and-one-way-edges),
[0247](decision-register.md#0247--entry-into-an-environment-and-its-record-normal-service-and-break-glass-entries-and-what-is-not-guaranteed) and
[0252](decision-register.md#0252--access-that-really-ends-one-passport-decisions-at-each-organization-and-only-short-credentials-for-people),
each ordinary link requires its own authorized direction. The two edges below
do not create a Personal → Team link or a right to forward access. Temporary
audited service entry under 0247 is separate. Neither the [web client](launchpad-development.md#chat-entry)
nor [native pairing](native-chat-pairing.md) establishes a server link.
When checking a [distribution change or return](update.md#chat-distributions),
verify the declared source, target, recorded origin and access in each case.
On removal, verify that affected work and streams end within the same 300 s
and that a pending result stays withheld even after access is granted again.
A successful unlink alone cannot demonstrate that outcome.

The [link code](../src/t3-links/links.ts) currently constructs a peer URL
from a validated Environment ID and recognizes the `t3code` host pattern.
This is specific to the link protocol. For interactive entry, use the
[recorded origin](hosted-entry.md#the-t3-code-link-chat). A change of host
would need both ends checked, including discovery, saved links and return.

## What the Platform does

Links follow the strict one-way hierarchy **`Personal → Work → Team`**:

- A person's **Personal Environment** (source-only) may link to each assigned
  **Work Environment**, never accepting inbound links (0091).
- A **Work Environment** may accept inbound links from its assigned person's
  Personal Environment and simultaneously link outbound to declared
  same-Organization **Team Environments** (`kind: "both"`).
- A **Team Environment** (target-only) accepts inbound links only from declared
  same-Organization Work Environments, never from Personal Environments and
  never linking outbound.
- A **Services Environment** (`assignment.kind === "services"`) participates in
  neither direction (`kind: "none"`). If an Environment transitions from Work
  or Team to `services` with recorded links, pending pairings, inbound
  sessions, a Lazurio-owned switch, or damaged state, the next look reconciles
  fail-closed: it unlinks owned outbound links, revokes owned inbound pairings
  and sessions, turns off the switch where Lazurio enabled it, and resets the
  recorded state to empty.

The Organization records each edge in its Deployment Repo and its Owner
confirms it; the gateway passes the eight link paths
(`GET /.well-known/t3/environment`, `POST /mcp`, `POST /oauth/mcp/register`,
`/decision`, `/token`, `GET /api/links/thread/stream`, `/history`, `/item`)
only from the declared source's tailnet address. Lazurio never creates or
removes an edge. Inside one, it pairs, renews and ends the link itself.

Each end acts only on its own handover and, where `access_service` is
declared in the handover, on live answers from its home Conglomerate Host
access service. The Launchpad runs a full look every five minutes where it sets
Executor up, plus an independent 15-second tick for bounded target lease
enforcement and prompt source recovery; `lazurio machine t3-links` runs one
full look. Target-side operations and brief atomic state commits share
`t3-links.lock`, while full outbound source syncs serialize on a separate
`t3-links-source.lock` so slow outbound SSH calls never block 15-second target
lease enforcement.

## Live leases and five-minute revocation (decision 0252)

When an Environment's handover declares `access_service`, live access-service
leases replace static handover peer lists for PeerLink admission and
enforcement:

- **Sole inbound authority on targets (zero handover fallback).** On a Work or
  Team Environment with `access_service`, `GET /v1/t3-link-sources`
  (`machines.t3-link-sources.v1`) is the only inbound authorization source.
  Static `relationships.peers` entries are never used as a fail-open fallback.
  The target validates the entire response strictly (unique `source_node_name`
  and `source_node_id`, `/32` IPv4 CIDRs, RFC 3339 UTC instants, and
  direction consistency: `work` admits only `personal` sources, `team` admits
  only `work` sources) and cross-checks `target.kind` against its own local
  assignment. Any pre-existing non-lease-managed inbound entry left from before
  `access_service` was enabled fails closed and is revoked.
- **210-second local lease ceiling, lock isolation, and 300-second revocation
  budget.** Every accepted `valid_until` is locally clamped to at most
  `now + 210 s` (`t3LinkLeaseMaxTtlMs`), so a skewed authority clock can never
  push local enforcement past the lease window. Full outbound source syncs hold
  `t3-links-source.lock` and run `GET /v1/targets`, outbound RPC, and SSH
  pairing outside `t3-links.lock`, acquiring `t3-links.lock` only for brief
  atomic read-merge-write commits that preserve the freshest on-disk `inbound`
  map. Target lease enforcement, pre-pair, and settle run under `t3-links.lock`
  with a `2 s` authority HTTP timeout (`t3LinkAuthorityTimeoutMs`), a `5 s`
  local `t3` CLI revocation timeout (`t3LinkRevokeCliTimeoutMs`), shared
  pairing/session snapshots, and concurrent revocations across both multiple
  sources and multiple sessions. Combined with the 15-second enforcement tick
  (`<= 15 s` tick + `<= 12 s` bounded enforcement `<= 30 s`), T3 Code's stream
  re-check (`<= 30 s`), and `30 s` of headroom, worst-case revocation across
  both `Personal -> Work` and `Work -> Team` stays within decision 0252's
  `<= 300 s` bound (`210 + 30 + 30 + 30 <= 300 s`) even during slow outbound
  SSH syncs or simultaneous multi-source revocations.
- **Enforced at all three lifecycle points under `t3-links.lock`:**
  1. **Pre-pair (`t3-link-pair`):** calls a fresh `GET /v1/t3-link-sources`
     (`2 s` timeout) before issuing any code. `503` / unreachable refuses with
     `authority-unavailable`; `403`, malformed data, target-kind mismatch, or
     an absent/expired source refuses with `source-not-authorized` and
     initiates fail-closed concurrent revocation of any recorded
     sessions/pairings for that source. If an existing inbound entry has
     expired locally, has `revoking: true`, or has a different `sourceNodeId`,
     `sourceEnvironment`, `assignmentGeneration`, or
     `targetAssignmentGeneration`, its old pairing and sessions must be revoked
     first before any new code is issued. Immediately after `t3 auth pairing
     create` succeeds and `pairingId` is persisted to `t3-links.json`,
     `issueLinkPairing` re-checks both the committed local `validUntil`
     deadline and live `GET /v1/t3-link-sources` BEFORE returning the
     credential to the caller: if the lease expired, was withdrawn, returned
     `403`/`503`, or changed generation while pairing creation was in flight
     (including across an out-of-band enforcement pass), the newly created code
     is revoked immediately in T3 Code and never returned.
  2. **Settle (`t3-link-settle`):** checks the committed local `validUntil`
     deadline before settling (persisting `revoking: true` even if local
     settlement fails on an already-expired entry), settles the spent pairing
     into `inbound[source].sessions`, and checks the committed local deadline
     both BEFORE and AFTER querying `GET /v1/t3-link-sources` (`2 s` timeout).
     An expired lease is never revived by a fresh `200 OK` authority answer; if
     the lease expired, was withdrawn, returned `403`, or changed generation
     during the pairing window, the newly settled session is revoked
     immediately fail-closed.
  3. **Independent 15-second enforcement (`enforceT3LinkLeases` /
     `enforceT3LinkLeasesBounded` / `t3LinkLeaseEveryMs`):** runs immediately at
     Launchpad startup and every 15 seconds. It holds `t3-links-enforce.lock` so
     overlapping target `t3-link-pair` and `t3-link-settle` requests yield
     immediately as `busy` instead of starving expiry enforcement, waits at most
     `2 s` (`t3LinkEnforceLockTimeoutMs`) for `t3-links.lock` (never stalling
     the 15-second timer or blocked by slow outbound source syncs holding
     `t3-links-source.lock`), and if an already-in-flight target pairing or
     settlement call still holds `t3-links.lock` past `2 s`, immediately runs
     lock-free out-of-band revocation (`enforceT3LinkLeasesOutOfBand`) against
     the atomic `t3-links.json` snapshot to kill every expired, `revoking`,
     withdrawn, or generation-changed entry's pairings, recorded sessions, and
     (after an atomic post-listing recheck of `t3-links.json` confirming no
     other source holds a pairing) any sessions created by a spent unsettled
     pairing in T3 Code (`<= 2 s` HTTP + `<= 5 s` concurrent CLI) without
     touching unrelated sources or writing `t3-links.json` until the lock is
     acquired. When `inbound` is empty and
     state is undamaged, it returns immediately with zero `t3` or access-service
     calls. Otherwise it checks every governed entry's committed local deadline
     BEFORE calling `GET /v1/t3-link-sources`: any already-expired, unmanaged,
     skewed, or `revoking: true` entry transitions to `revoking: true` and
     closes immediately first, so offline-wake or expired sessions are never
     revived by a fresh `200 OK` answer and must perform a fresh pairing. Only
     locally valid surviving entries query `GET /v1/t3-link-sources` (`2 s`
     timeout), re-checking committed local deadlines again after HTTP returns,
     refreshing still-matching live leases (clamped `<= now + 210 s`),
     revoking withdrawn / `403` / kind-mismatched / generation-changed entries
     concurrently (`5 s` CLI timeout), and never extending `validUntil` during
     `503` / unreachable / malformed outages.
- **Durable revocation and Team colleague isolation.** Before invoking `t3`,
  Launchpad persists `revoking: true` to `t3-links.json`. A `revoking: true`
  entry is never un-revoked silently even if the source later reappears; its
  old pairing and sessions must finish revoking and the entry is removed first
  so a fresh pairing starts clean. If `t3 auth pairing revoke` or `t3 auth
  session revoke` fails, remaining pairings/sessions stay persisted with
  `revoking: true` and are retried on every 15-second tick (and across
  Launchpad restarts) until closed. On a Team Environment, revoking one
  colleague's Work source revokes only that source's pairing and sessions,
  leaving other colleagues' PeerLinks and unrelated manual MCP sessions intact.
- **Live source discovery, 60-second loopback link health probe, and fast
  transient-outage auto-recovery.** On Personal and Work sources with
  `access_service`, `syncT3Links` queries `GET /v1/targets` to discover live
  `Personal -> Work` targets (including dynamically assigned Environments
  absent from static handover `peers`) and same-Organization `Work -> Team`
  targets (`403` fails closed and unlinks Lazurio's recorded links; `503` /
  unreachable / malformed preserves recorded links while targets enforce their
  `<= 210 s` leases independently). Transient pairing and outage causes
  (`target-unreachable`, `authority-unavailable`, `pairing-busy`, and failed
  `GET /v1/targets` discovery) use short bounded exponential backoff
  (`30 s -> 60 s -> 120 s`, capped at 2 minutes) driven by the 15-second tick.
  In addition, when a source has recorded links that are neither `pending` nor
  inside an unelapsed retry backoff, the 15-second tick performs a lightweight
  loopback `peerLinks.list` probe every 60 seconds (`t3LinkSourceHealthEveryMs`,
  with zero SSH calls, zero `t3-links.lock` acquisitions, and zero RPC calls
  when `links` is empty) so links revoked silently on a target—even while the
  source's own `GET /v1/targets` stayed `200 OK` healthy—are detected and
  re-paired within roughly one to two minutes of recovery without waiting for
  the five-minute full sync or manual intervention. Hard refusals
  (`pairing-refused`, `link-refused`, `node-unknown`) keep the 15-minute
  `retryAfterMs` wait.

| | Personal Environment (source) | Work Environment (target) |
|---|---|---|
| Edge, as its handover shows it | an assigned peer (`access: "assigned"`, its Environment id, account and host key) | an inbound SSH peer that is a personal Machine |
| `linkedEnvironmentsEnabled` | on while it has an edge, through its running server | on while it has an edge, through its running server |
| Pairing | asks the target over `ssh <Environment id>` for a code (`lazurio machine t3-link-pair --source <its node>`), links to `https://t3code.<Environment id>.lazurio.io` with `full-access` through its server (`peerLinks.link`) and asks the target to settle it (`lazurio machine t3-link-settle --source <its node>`) | issues one code at a time, only for a source its handover names: records the source, the time and the sessions of linked T3 Code that exist already, turns its switch on, then issues a code that lives two minutes (`t3 auth pairing create`); once the code is spent or gone, the new session is that source's, by id |
| Renewal | the same steps once fewer than seven days are left of the 30-day token, or when T3 Code reports the link expired or failing | settling the new code revokes the source's earlier sessions, by id |
| Failure | a hard refusal waits 15 minutes, transient failures use the shorter backoff above, the unspent code revoked on the target; an outcome that is not certain (a lost answer, a timeout) holds the Environment until its code has certainly expired and is never taken as Lazurio's | a code nobody spent is let go once it has certainly expired |
| Edge removed | forgets only its own links (`peerLinks.unlink`), recognised by the peer id and `linkedAt` of T3 Code's answer to its own request | revokes a code still out, settles it, then revokes exactly the sessions that source owns |
| Switch off | with the last link, only where Lazurio turned it on | with the last edge, only where Lazurio turned it on |

The target ends the sessions itself because the source loses its SSH route
together with the edge.

## T3 Code's own API

Every change of T3 Code goes through the running server, the one owner of its
settings (decision F51) and of its links: the Chat's RPC over `/ws` on
loopback, the one T3 Code's own clients use (`packages/contracts/src/rpc.ts`).
The switch is `server.updateSettings` with `{patch: {linkedEnvironmentsEnabled}}`,
the link `peerLinks.link`, `peerLinks.list` and `peerLinks.unlink`. The file
`settings.json` is only read. A look takes a session of T3 Code's own for
itself: `t3 auth session issue` with exactly `access:read`, `access:write` and
`settings:write` and a life of two minutes prints the token on its standard
output; it goes into the `Authorization` header of the WebSocket upgrade and
the session is revoked when the look ends. No lasting secret is added. Without
a running server nothing changes: a look answers `server-down`.

## Secrets

The pairing code goes from the target's T3 Code to its Lazurio, over SSH to
the source's Lazurio and into the one `peerLinks.link` request on loopback. It
is on no command line of either end, and it never reaches a file, a log, the
state or a report; neither does the session's token. Every value that reaches
the target's shell is checked as one token first. The tests prove this on
both ends with real processes.

## Ownership and recovery

What Lazurio owns it knows only by identifiers T3 Code gave and that it has
checked, never by a label, an address or a failure that may have hidden a
success; it is recorded before anything is opened:

- the source records each link by the peer id and the moment T3 Code linked
  it (`linkedAt`). T3 Code keeps one link per peer, so a link the person makes
  over Lazurio's has another moment and is the person's from then on; a link
  at the same address that Lazurio did not make is the person's
  (`person-link`) and is never renewed or forgotten;
- only T3 Code's own answer to Lazurio's `peerLinks.link` request proves a
  link Lazurio's. When that answer is lost or is a refusal, no link is ever
  taken as Lazurio's afterwards: T3 Code's list cannot tell the link of the
  attempt from one the person made after it. The pairing under way
  (`pending`, written before the code is asked for) only holds the
  Environment, so no second pairing runs over it, until its code has
  certainly expired (ten minutes), also when the edge went meanwhile. A link
  it may have made is then the person's; nothing stays open, because the
  target owns the session of Lazurio's code by its own record and revokes it
  when the edge goes;
- the target issues a code only while no other code is out, Lazurio's or one
  the person issued, and records, before the code exists, the source and the
  sessions of linked T3 Code that exist already. T3 Code does not record which
  code a session came from (`auth_sessions` has no pairing column and the
  session list shows none), so the target counts every new session of a
  linked T3 Code that nobody owns and that appears while the code is out
  (until it is spent, at most five minutes) as that source's, by id, across
  renewals and whatever label its Chat answers with. When an edge goes,
  exactly the sessions that source owns are revoked. Other sources' sessions
  stay, and so do the person's own, except one that appeared while
  Lazurio's code was out (see the limits below);
- `enabledByLazurio` is written before Lazurio turns a switch on.

The state is `~/.local/state/lazurio/t3-links.json` (0600). A look cut off at
any point leaves a state the next look finishes or undoes. A state that is
there but cannot be read, or that is missing while something may be open or
may still open (the switch on, or on the target a session of a linked T3 Code
or a code of Lazurio's still out), fails closed. On the target every code of
Lazurio's still out (Lazurio labels each `lazurio-link`) is revoked first, so
none can open a session nobody owns once the switch is on again; then the
switch goes off through the server and every session of a linked T3 Code is
revoked. Only then is a new state written (`closed`), and
the next looks build again from the handovers. A source keeps its links when
it closes, since the target is where access is granted. This holds with
or without an edge: a missing state is idle only once the switch is shown to
be off and, on the target, no linked session and no code of Lazurio's
exists; an empty state is then
written so later looks need not ask T3 Code again. A pairing request over a
missing state closes what may be open the same way before it records the
source and issues a code, and issues none when it cannot. Closing needs the
running server; until it answers nothing is replaced (`close-failed`). A
target with a damaged state issues no code.

## The first link and its confirmation

Decision 0157 wants the person to confirm the first link into each Work
Environment once, with a button in Lazurio, and allows pairing inside an edge
the Owner confirmed without it until that confirmation is built with the
rework of Lazurio Auth. This implementation pairs automatically. The button
would sit in the Launchpad of the Personal Environment, beside the assigned
Work Environment, and needs:

- a record of the confirmation per Work Environment that the source's look
  reads before its first pairing, issued and revocable in one place (Lazurio
  Auth after its rework);
- the Launchpad page and its route, behind the person's own sign-in;
- a state for a link that waits for confirmation, so the look reports it
  instead of pairing.

Renewal needs no confirmation.

## What agents are told

The generated `AGENTS.md` of a Personal Environment lists its assigned Work
Environments in „Z tohoto Osobního Prostředí“ (template revision
`base-instructions-139`). With the links it says how to find and use them
through T3 Code's tools (`t3_environment_links`, `environmentId` with the
target's `threadId`, `delegate_task` with `target.environmentId` and
`target.projectId`), that only Lazurio pairs, renews and ends them, how often
it tries and that a link that does not come within half an hour is reported to
the user, since a stopped T3 Code or an unreachable Environment keeps it away.
Buddy GEN4's own instructions (`~/Buddy/AGENTS.md` and its skill
`buddy-vlakna`, rendered by `src/folder/buddy-gen4.ts`) tell him to use the
linked Environments listed by `t3_environment_links` with their
`environmentId`, and otherwise to go over SSH along the managed paths.

## Known limits

- The source names itself to the target by its handover's
  `network.headscale_hostname`; when `access_service` is declared, the target
  accepts that node only when live `GET /v1/t3-link-sources` lists it with an
  unexpired lease and matching direction (`personal` into `work`, `work` into
  `team`); without `access_service`, the target accepts it only when its own
  handover names that node as an inbound peer of the permitted direction.
- An accepted limit, in the safe direction: every new session of a linked
  T3 Code that appears on the target while Lazurio's code for a source is out
  (until the code is spent, at most five minutes) is counted as that pairing's
  source's, whatever its label, and is revoked with that source's edge or at
  its next renewal. A person who links another T3 Code to this Work
  Environment in exactly that window may lose that session; nothing stays
  open. Lazurio waits while any other code is out, and without the gateway's
  sign-in only an edge's source can reach the link's four `POST` paths, which
  pair and use a link, so the window is short and narrow. The description
  `GET /.well-known/t3/environment` issues no session. Its use on a declared
  edge establishes no general native pass-through. Telling
  the sessions apart for certain would need T3 Code to record which code a
  session came from. The label is not used to narrow it: it can change, and a
  wrong filter would leave the session of Lazurio's code owned by nobody.
- After a lost answer, the link the attempt may have made is the person's, so
  Lazurio neither renews nor removes it; it works until it expires or the
  edge goes. To hand the Environment back to Lazurio, the person forgets that
  link in Settings → Connections of the Personal Environment's Chat, and the
  next look pairs again.
- A person who turned the switch on by hand before Lazurio's first look with
  an edge sees it closed once and then turned on as Lazurio's.

## Not covered here

- The gateway's paths (Machines) and T3 Code's guard against incoming links in
  a Personal Environment (fork) are separate changes, and both must be in
  place before links are relied on.
- A live trial needs the edge recorded and applied in the Organization's
  Deployment Repo, the gateway released and this change released to both
  Environments.
