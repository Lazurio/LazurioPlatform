# Native Lazurio Chat Pairing & Target-Enforced Revocation

## Which entry applies

- For [web Chat](hosted-entry.md#the-t3-code-link-chat), including a web page
  opened in the [existing Lazurio App](launchpad-development.md#chat-and-shared-views),
  follow browser admission and same-origin self-pairing. The user needs no
  T3 pairing code. Opening that page is separate from requesting a native session.
- A native client needs a gateway that supports the dedicated
  `POST /.lazurio/native/chat/pairing` route and a short-lived Lazurio Auth
  bearer with the exact `lazurio-native-chat-pairing` audience and scope
  ([0157](decision-register.md#0157--entry-to-a-personal-environment-uses-the-same-gateway-with-a-narrow-exception-for-native-t3-pairing),
  [0214](decision-register.md#0214--personal-environments-at-scale-assignment-in-lazurio-auth-and-a-sign-in-client-per-environment)).
  The internal loopback routes below are for the helper alone. A token from
  Settings → Connections cannot replace admission. Never fall back to the
  browser cookie endpoint for a native session.
- A system Tailscale node needs approval in the correct network. Offer
  unmodified upstream desktop or phone clients only after verifying that
  specific path (0241, 0246). Network access alone grants no session.
  [Server links](t3-links.md) have their own source checks and leases.

The [handler](../src/launchpad/native-chat-pairing.ts) and
[server wiring](../src/launchpad/server.ts) describe Platform's side.
Verify the actual gateway, authority and client before relying on it for
either [Chat distribution](update.md#chat-distributions). See the
[access model](environment-access.md#session-refresh-at-every-gateway-decision-0247-and-t3-code-revocation-decision-0252)
and [decision 0252](decision-register.md#0252--access-that-really-ends-one-passport-decisions-at-each-organization-and-only-short-credentials-for-people).

## Overview

For a native session the local gateway helper authenticates the client
against Lazurio Auth, maintains a
short-lived lease (`<= 300 s`, hard session wall `<= 8 h`), and exchanges
loopback HTTP calls with Launchpad on the same Environment:

1. **Gateway helper → Launchpad:** `POST /api/internal/native-chat/pairing`
   mints a single-use T3 pairing credential explicitly bound to `leaseId` and
   an exact target-side absolute session deadline via `t3 lazurio pairing
   --base-dir <dir> --ttl <sec>s --lease-id <leaseId> --session-expires-at
   <ISO-UTC> --label "<label>" --json`.
2. **Launchpad → Gateway helper:** `GET http://127.0.0.1:4182/native-chat/lease/<leaseId>`
   independently confirms the lease server-to-server before minting and during
   periodic enforcement. When a confirmed renewal advances the clamped lease
   deadline (`<= 240 s` ahead and `<= 8 h` session wall), Launchpad extends
   active sessions in place via `t3 lazurio lease-extend --base-dir <dir>
   --lease-id <leaseId> --expires-at <ISO-UTC> --json`.
3. **Gateway helper → Launchpad:** `POST /api/internal/native-chat/revoke`
   actively revokes matching pairings and sessions on removal/logout and records
   bounded revocation tombstones under the state lock.

The commands above show the baseline. Trusted server configuration can opt
new leases into `nativeLeaseAuthorizationV1` (off by default). Those leases
keep `--native-lease-authorization-v1` on extension even if the option is
later turned off. HTTP input cannot select it. This option alone does not
establish authorization continuity across clients or restarts.

Every T3 session minted through this path carries the exact subject
`lazurio-native-lease:<leaseId>`. Browser sessions (`one-time-token`) and
PeerLink sessions (`mcp-client`) are strictly disjoint and are never revoked by
native-lease enforcement or damaged-state recovery.

Public Environments (`entry.audience === "public"`) never enable these routes
and always answer `404 { "error": "not-found" }`.

---

## Common Loopback Transport & Security Guards

Both Launchpad endpoints (`POST /api/internal/native-chat/pairing` and
`POST /api/internal/native-chat/revoke`) enforce the following guards before
parsing the request body:

- **Loopback peer IP only:** peer address must be IPv4 `127.0.0.0/8`, IPv6
  `::1`, or IPv4-mapped `::ffff:127.0.0.0/8`; otherwise `403 { "error": "denied" }`.
- **Loopback listener `Host` only:** `Host` header must match the Launchpad's
  exact bound loopback listener (`127.0.0.1:<port>`, `localhost:<port>`, or
  `[::1]:<port>`), blocking reverse-proxied external requests; otherwise
  `403 { "error": "denied" }`.
- **Method:** `POST` only; any other method returns
  `405 { "error": "method-not-allowed" }`.
- **Query string:** forbidden; any query parameters return
  `400 { "error": "invalid-request" }`.
- **Forbidden browser & proxy headers:** any request carrying `Cookie`,
  `Origin`, `Sec-Fetch-*`, `X-Forwarded-For`, `X-Forwarded-Host`, or
  `X-Forwarded-Proto` is refused with `403 { "error": "browser-request" }`.
- **Content-Type:** required `application/json` (optional parameters such as
  `; charset=utf-8` allowed); otherwise `400 { "error": "invalid-request" }`.
- **Response headers:** every response sets `Cache-Control: no-store` and
  `X-Content-Type-Options: nosniff`.
- **Body size limit:** `4096` bytes maximum.

---

## 1. `POST /api/internal/native-chat/pairing`

Mints a single-use native T3 pairing credential for an active lease after
confirming the lease with the local gateway helper and verifying BOTH
`nativeLeaseBinding: true` and `nativeLeaseExtend: true` from
`t3 lazurio capabilities`.

### Request JSON

Strict JSON object (`<= 4096` bytes, no unknown keys):

```json
{
  "leaseId": "lease_0123456789abcdef",
  "subject": "11111111-1111-4111-8111-111111111111",
  "organization": "33333333-3333-4333-8333-333333333333",
  "grant": "assignee",
  "username": "alice",
  "expiresAt": "2026-12-07T12:05:00.000Z",
  "sessionExpiresAt": "2026-12-07T20:00:00.000Z"
}
```

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `leaseId` | string | yes | `^[A-Za-z0-9_-]{16,128}$` |
| `subject` | string | yes | Lowercase RFC 4122 UUID |
| `grant` | string | yes | `"assignee"` \| `"service"` \| `"team-member"` (`personal-vm` admits `"assignee"` only; `"assignee"` must match the Environment's assigned subject when configured) |
| `expiresAt` | string | yes | Strict RFC 3339 UTC (`Z` or `+00:00`, no calendar rollover), strictly `> now` and `<= now + 300s` |
| `sessionExpiresAt` | string | yes | Strict RFC 3339 UTC (`Z` or `+00:00`), strictly `> now` and `<= now + 28800s` (8 hours) |
| `organization` | string \| null | no | Lowercase UUID or positive decimal GitHub organization ID (`^[1-9][0-9]{0,19}$`), or `null` / omitted |
| `username` | string \| null | no | Valid Lazurio username (`3..39` lowercase alphanumeric / single hyphens), or `null` / omitted (used only for the T3 session display label `Lazurio App · <username>`) |

### `200 OK` Response JSON

```json
{
  "kind": "native-chat-pairing",
  "credential": "<one-time-t3-pairing-token>",
  "expiresAt": "2026-12-07T12:01:00.000Z",
  "leaseExpiresAt": "2026-12-07T12:04:00.000Z",
  "sessionExpiresAt": "2026-12-07T20:00:00.000Z"
}
```

The three timestamps are distinct and MUST NOT be conflated:

- **`expiresAt`**: Expiry of the **one-time pairing credential** returned by
  `t3 lazurio pairing`, clamped to `<= min(parsed.expiresAt, leaseExpiresAt)`
  with `--ttl` bounded to `min(60, floor((leaseExpiresAt - now) / 1000))`
  (refusing `< 1 s` with `403 { "error": "lease-expired" }`).
- **`leaseExpiresAt`**: Launchpad's **effective local lease deadline**, clamped
  to `min(incomingExpiresAt, sessionExpiresAt, now + 240 s)`. Even when the
  gateway helper sends `now + 300 s`, Launchpad clamps, stores, and passes
  `--session-expires-at <leaseExpiresAt>` (`<= now + 240 s`, never 8 hours) so
  the T3 session itself carries a target-side fail-closed deadline well inside
  the 300 s decision 0252 ceiling.
- **`sessionExpiresAt`**: Absolute **hard session wall** (`<= now + 8 h`,
  immutable for the lifetime of a given `leaseId`).

### No-Shortening & Immutable Session Wall Authority Contract

For any active `leaseId`, the lease authority MUST uphold two strict invariants:

1. **`sessionExpiresAt` is immutable** once initially accepted for `leaseId`
   (it is never extended and never shortened in place).
2. **`expiresAt` is monotonically non-decreasing** for `leaseId` (it advances
   only on confirmed renewals up to `min(now + 300 s, sessionExpiresAt)`, which
   Launchpad clamps to `<= min(now + 240 s, sessionExpiresAt)`).

Early termination of an active lease is **always** an explicit revocation
(`404 Not Found` / `active: false` on `GET /native-chat/lease/<leaseId>` and
`POST /api/internal/native-chat/revoke`), **never** an in-place shortening of
`expiresAt` or `sessionExpiresAt` on an active `leaseId`.

If any incoming `POST /api/internal/native-chat/pairing` request or
`GET /native-chat/lease/<leaseId>` response violates this invariant by
reporting a shorter `expiresAt` or shorter `sessionExpiresAt` for an existing
`leaseId`, Launchpad treats it identically to an immediate `404` revocation:
it refuses issuance (`403 { "error": "lease-unconfirmed" }`), preserves the
committed target-side deadline on the `revoking: true` retry record (never
recording or promising an unenforced shorter wall), persists a `revokedLeases`
tombstone and increments `revocationSeq`, stops all `lease-extend` calls, and
immediately revokes all unspent pairings and live T3 sessions (retrying durably
on every enforcement tick if T3 revocation fails while target-side
`auth_sessions.expires_at <= 240 s` enforces the `<= 300 s` decision `0252`
ceiling).

### Target-Side Absolute Deadline, Delayed Creation/Redemption & Lease Extension

Rather than minting an 8-hour relative `--session-ttl` that could outlive
revocation failures or drift past `sessionExpiresAt` under creation/redemption
delays, Launchpad binds the exact absolute UTC deadline directly in T3:

```text
leaseExpiresAt = min(incomingExpiresAt, sessionExpiresAt, now + 240s)
pairingTtlSeconds = min(60, floor((leaseExpiresAt - preMintNow) / 1000))
if pairingTtlSeconds < 1 -> refuse with 403 { "error": "lease-expired" }
```

1. **Mint (`t3 lazurio pairing`):** Launchpad invokes
   `t3 lazurio pairing --base-dir <dir> --ttl <pairingTtlSeconds>s --lease-id <leaseId> --session-expires-at <leaseExpiresAt> --label "<label>" --json`.
   T3 sets `auth_sessions.expires_at` to the **exact absolute UTC instant**
   `leaseExpiresAt` and refuses consumption if redeemed at or after
   `leaseExpiresAt`. Neither subprocess startup delay nor redemption at the
   final millisecond of `--ttl` can push session expiry 1 ms past
   `leaseExpiresAt` or the 8-hour `sessionExpiresAt` ceiling.
2. **Post-mint clock, in-flight isolation & revocable `pairingId` check:**
   Before spawning `t3 lazurio pairing`, Launchpad records an in-flight mint
   marker (`inFlightMints`, bounded to 60 s) on the lease under the state lock
   and clears it on post-mint completion. Launchpad strictly requires a valid
   revocable `id` matching `^[A-Za-z0-9_-]{1,128}$` in the pairing JSON output
   and never returns an unindexed credential. If `t3 lazurio pairing` times out
   or exits `0` with a missing/invalid `id` or malformed JSON, Launchpad fails
   closed with `503 { "error": "t3-pairing-failed" }`, marks the lease
   `revoking: true` and `pairingSweepPending: true`, runs lease-scoped pairing
   discovery (matching `subject` strictly to `lazurio-native-lease:<leaseId>`
   when present, and deferring unindexed label-only sweeps whenever another
   non-revoking lease has an active in-flight mint so another lease's pairing
   is never swept mid-mint), and sweeps every `lazurio-native-lease:<leaseId>`
   session. If pairing listing, pairing revocation, or lock acquisition fails,
   Launchpad retains `pairingSweepPending: true` (including via deferred
   recovery on lock-busy and startup/TTL recovery after a crash) and never
   deletes the lease until discovery and every revocation succeed. If
   subprocess execution delayed past `leaseExpiresAt`, Launchpad immediately
   revokes the minted pairing ID and refuses with
   `403 { "error": "lease-expired" }`.
3. **Bounded extension (`t3 lazurio lease-extend`) & same-lease remints:**
   During periodic enforcement, when the gateway helper confirms an active
   lease whose clamped deadline
   `nextLeaseExpiresAt = min(helper.expiresAt, lease.sessionExpiresAt, now + 240s)`
   advances past the stored `lease.expiresAt` (while
   `now < lease.sessionExpiresAt`), Launchpad invokes
   `t3 lazurio lease-extend --base-dir <dir> --lease-id <leaseId> --expires-at <nextLeaseExpiresAt> --json`
   (5 s CLI timeout, concurrent across advancing leases). Likewise, when a
   second pairing mint arrives for an existing active `leaseId` with a later
   clamped deadline, Launchpad keeps the stored `lease.expiresAt` at its
   previous bound until `t3 lazurio lease-extend` confirms existing live
   sessions moved forward too; if `lease-extend` fails during the remint,
   stored `lease.expiresAt` remains at the shorter bound so the next
   enforcement pass at the same helper deadline retries `lease-extend`. T3
   updates `auth_sessions.expires_at` in place only for active
   (`revoked_at IS NULL AND expires_at > now`) sessions within `<= now + 300 s`,
   keeping live WebSockets connected smoothly up to the 8-hour
   `sessionExpiresAt` wall.

### Error Responses

| Status | Body | Meaning |
| --- | --- | --- |
| `400` | `{ "error": "invalid-request" }` | Missing/non-JSON `Content-Type`, query string present, body empty or `> 4096` bytes, malformed JSON, unknown keys, invalid field format, or out-of-range timestamps |
| `400` | `{ "error": "invalid-lease" }` | Existing active record for `leaseId` has conflicting `subject`, `grant`, or `organization`, or normalized lease fails validation |
| `403` | `{ "error": "denied" }` | Non-loopback peer IP or non-listener `Host` header |
| `403` | `{ "error": "browser-request" }` | Forbidden browser or proxy header present (`Cookie`, `Origin`, `Sec-Fetch-*`, `X-Forwarded-*`) |
| `403` | `{ "error": "lease-unconfirmed" }` | Environment policy denies grant/subject, gateway helper returned `404`/`active !== true`/invalid or mismatched lease, `leaseId` is present in revocation tombstones (`revokedLeases`), or a concurrent revoke arrived before or during minting (in which case the just-minted pairing and any matching sessions are immediately revoked before returning `403`) |
| `403` | `{ "error": "lease-expired" }` | Fewer than `1 s` remain before the clamped `leaseExpiresAt`, or the deadline passed before or during `t3 lazurio pairing` (in which case any just-minted pairing is immediately revoked) |
| `404` | `{ "error": "not-found" }` | Native chat pairing is disabled (public Environment or unconfigured local Environment) |
| `405` | `{ "error": "method-not-allowed" }` | HTTP method is not `POST` |
| `409` | `{ "error": "t3-launcher-missing" }` | `t3` executable not found on `PATH` |
| `501` | `{ "error": "t3-native-lease-unsupported" }` | Installed `t3` does not report BOTH `nativeLeaseBinding: true` and `nativeLeaseExtend: true` in `t3 lazurio capabilities` |
| `503` | `{ "error": "t3-pairing-failed" }` | `t3 lazurio pairing` failed, timed out, or produced malformed JSON / missing or invalid revocable `id` (unindexed pairings and matching lease sessions are swept fail-closed and no credential is returned) |
| `503` | `{ "error": "closing" }` | Launchpad is shutting down |
| `503` | `{ "error": "helper-unavailable" }` | Loopback helper timed out (`2 s`), was unreachable, or returned `5xx` |
| `503` | `{ "error": "lease-state-damaged" }` | Local lease state file was corrupt/unreadable; Launchpad failed closed by revoking all native pairings and `lazurio-native-lease:*` sessions and resetting state |
| `503` | `{ "error": "lease-state-busy" }` | Could not acquire `~/.local/state/lazurio/native-chat-leases.lock` within lock timeout |

---

## 2. `POST /api/internal/native-chat/revoke`

Actively revokes unspent native pairings and live T3 sessions matching a single
selector and persists bounded revocation tombstones.

### Request JSON

Strict JSON object (`<= 4096` bytes) containing **exactly one** selector key:

```json
{ "leaseId": "lease_0123456789abcdef" }
```
```json
{ "subject": "11111111-1111-4111-8111-111111111111" }
```
```json
{ "organization": "33333333-3333-4333-8333-333333333333" }
```
```json
{ "all": true }
```

Selector constraints match those in `POST /api/internal/native-chat/pairing`
(`organization` accepts either a lowercase UUID or a positive decimal GitHub
organization ID).

### `200 OK` Response JSON

```json
{
  "kind": "native-chat-revoked",
  "revokedLeases": 1,
  "revokedSessions": 2
}
```

### Tombstone & Revocation Ordering Semantics

1. Under `~/.local/state/lazurio/native-chat-leases.lock`, Launchpad writes
   bounded tombstones into `revokedLeases` (`leaseId -> revokedAt` ISO UTC,
   pruned after 24 hours and capped at 4,096 entries) for every matched lease
   **and for any explicit `leaseId` selector even when that `leaseId` is not
   yet in `leases`**, increments `revocationSeq`, marks matched leases
   `revoking: true`, and persists state **before** invoking `t3` and **before**
   releasing the lock.
2. Any pairing request that already passed `GET /native-chat/lease/<leaseId>`
   before revocation sees either the `leaseId` tombstone (failing closed
   immediately with `403 lease-unconfirmed`) or the incremented `revocationSeq`
   (triggering a fresh helper confirmation before minting). A concurrent revoke
   that arrives while `t3 lazurio pairing` is in flight causes the post-mint
   lock step to revoke the newly minted pairing and any sessions for that
   `leaseId` immediately and refuse with `403 lease-unconfirmed`.
3. Every unspent `pairingId` is revoked **first** (`t3 auth pairing revoke`,
   `5 s` CLI timeout, concurrent across pairings). Strictly **after** pairing
   revocations complete, Launchpad lists live sessions (`t3 auth session list
   --json`, `5 s` timeout) and revokes every session whose exact subject is
   `lazurio-native-lease:<leaseId>` (`t3 auth session revoke`, `5 s` timeout,
   concurrent across sessions). Browser (`one-time-token`) and PeerLink
   (`mcp-client`) sessions are never touched.

### Error Responses

| Status | Body | Meaning |
| --- | --- | --- |
| `400` | `{ "error": "invalid-request" }` | Missing/non-JSON `Content-Type`, query string present, malformed JSON, wrong number of selector keys, or invalid selector value |
| `403` | `{ "error": "denied" }` | Non-loopback peer IP or non-listener `Host` header |
| `403` | `{ "error": "browser-request" }` | Forbidden browser or proxy header present |
| `404` | `{ "error": "not-found" }` | Native chat pairing is disabled |
| `405` | `{ "error": "method-not-allowed" }` | HTTP method is not `POST` |
| `503` | `{ "error": "closing" }` | Launchpad is shutting down |
| `503` | `{ "error": "busy" }` | Could not acquire the lease state lock within timeout |
| `503` | `{ "error": "t3-missing" }` | `t3` executable not found on `PATH` (tombstones and `revoking: true` remain persisted) |
| `503` | `{ "error": "failed" }` | One or more T3 revocation calls failed or timed out (affected leases stay `revoking: true` for retry) |

---

## 3. `GET http://127.0.0.1:4182/native-chat/lease/<leaseId>`

Called server-to-server by Launchpad on loopback (default base URL
`http://127.0.0.1:4182/native-chat/lease`, configurable via explicit option,
`LAZURIO_NATIVE_CHAT_LEASE_CHECK_URL`, or derived from the same loopback origin
as the computers channel session check URL). Launchpad sends
`Accept: application/json`, disables redirects (`redirect: "manual"`), and
applies a strict `2 s` per-request timeout.

### `200 OK` Response JSON

Strict JSON object (`<= 4096` bytes, no unknown keys):

```json
{
  "active": true,
  "leaseId": "lease_0123456789abcdef",
  "subject": "11111111-1111-4111-8111-111111111111",
  "organization": "33333333-3333-4333-8333-333333333333",
  "grant": "assignee",
  "username": "alice",
  "expiresAt": "2026-12-07T12:05:00.000Z",
  "sessionExpiresAt": "2026-12-07T20:00:00.000Z"
}
```

- `active` MUST be boolean `true`.
- `leaseId`, if present, MUST exactly match the requested `<leaseId>` path
  segment.
- `subject`, `grant`, `organization`, `username`, `expiresAt`, and
  `sessionExpiresAt` follow the same strict validation rules and RFC 3339 UTC
  bounds (`expiresAt <= now + 300 s`, `sessionExpiresAt <= now + 28800 s`) as
  `POST /api/internal/native-chat/pairing`.

### `404` & Failure Semantics

- **`404 Not Found`** (or any non-`200` `4xx`, `active !== true`, malformed
  JSON, unknown keys, field mismatch, expired/out-of-range instants, or a
  no-shortening contract violation where `expiresAt` or `sessionExpiresAt`
  moves earlier than the recorded bound for that `leaseId`): classified as
  `unconfirmed`. Pairing requests fail closed with
  `403 { "error": "lease-unconfirmed" }` and revoke the lease; background
  enforcement immediately tombstones and revokes the lease's pairings and
  sessions while preserving the committed target-side deadline on retry.
- **`5xx`, network error, or `2 s` timeout:** classified as `unavailable`.
  Pairing requests fail closed with `503 { "error": "helper-unavailable" }`.
  During background enforcement, Launchpad **never** extends `expiresAt` or
  `sessionExpiresAt`; the local UTC wall-clock deadline (`<= 240 s`) revokes
  the lease automatically even during a complete helper/authority outage.

---

## End-to-End `<= 300 s` Revocation Budget & Target-Side Fail-Closed Proof

The calculation below depends on the consuming server enforcing the stated
deadlines. It is not a measurement of a deployed gateway. For 0252, verify
the last byte across all paths and termination of affected running work
within 300 seconds of removal, including after an outage or wake. Check
that pending results are withheld even after a new grant.

To keep total session and stream closure strictly within decision 0252's
300-second limit — even if a push-revoke is lost immediately after renewal,
Launchpad stalls, **or `t3 auth session revoke` fails or times out repeatedly**:

| Component | Budget |
| --- | --- |
| Target-side `auth_sessions.expires_at` (`--session-expires-at` / `lease-extend`, never extended without confirmed helper renewal) | `<= 240 s` |
| T3 linked-thread SSE session re-check window (`SessionStore.awaitInvalidation` closes WS/RPC at `expires_at`, SSE at `expires_at + 30 s`) | `<= 30 s` |
| **Worst-case target-side fail-closed last transferred byte (even under 100% T3 revoke CLI failure)** | **`<= 270 s <= 300 s`** |
| Fast-path active revocation when CLI is healthy (15 s enforcement tick + concurrent 2 s helper / 5 s CLI revocations) | `< 1 s` on push-revoke; `<= 15 s` on helper 404 |

Enforcement processes already-expired and `revoking: true` leases **first**
before issuing concurrent (`Promise.all`) helper checks and `lease-extend` calls
for remaining active leases, so local deadline expiry is never delayed behind
helper I/O. Even if every `t3 auth session revoke` invocation fails or times out
(leaving `revoking: true` durably persisted for retry), Launchpad never calls
`lease-extend` for revoked, unconfirmed, or helper-unavailable leases, so the
T3 session's own `auth_sessions.expires_at` terminates live WS/RPC traffic at
`<= 240 s` and SSE streams at `<= 270 s <= 300 s` after the last confirmed
renewal.

On Launchpad startup (`enforceNativeChatStartup`), before binding or serving any
requests:

- If `~/.local/state/lazurio/native-chat-leases.json` does not exist (idle
  Environment), startup returns immediately with **0 `t3` spawns**.
- If persisted or damaged lease state exists, Launchpad runs local wall-clock
  enforcement (`skipHelperRefresh: true`). If enforcement throws, returns
  `failed`, `busy`, or `t3-missing`, or leaves `pendingRetries > 0`, startup
  throws `NativeChatStartupEnforceError` and refuses to listen until expired or
  damaged sessions are confirmed closed.

---

## Local State & Operator CLI

- **State file:** `~/.local/state/lazurio/native-chat-leases.json` (mode `0600`,
  coordinated with kernel `flock` on `native-chat-leases.lock`).
- **Idle zero-spawn guarantee:** when the state file is absent or has zero
  active leases, the 15-second background enforcement loop returns immediately
  with zero `t3` process spawns.
- **Operator commands:**
  - `lazurio machine enforce-chat-leases [--revoke-legacy]`: runs one
    enforcement pass plus legacy `> 30 day` session inventory (and optional
    revocation of legacy unowned sessions).
  - `lazurio machine revoke-chat-sessions (--lease <id> | --subject <uuid> | --organization <id> | --all)`:
    immediately tombstones and revokes matching native leases and sessions.
