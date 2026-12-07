# Native Lazurio Chat Pairing & Target-Enforced Revocation

Status: implemented in `src/launchpad/native-chat-pairing.ts` and wired in
`src/launchpad/server.ts` and `src/machine/cli.ts`. It carries out root
decisions 0157 (amended 2026-12-05/06), 0214, and 0252 (see
`docs/decision-register.md`).

## Overview

Native clients (Lazurio App and native Chat clients) never use browser cookie
self-pairing (`GET /.lazurio/chat/pairing`). Instead, the Environment's local
gateway helper authenticates the client against Lazurio Auth, maintains a
short-lived lease (`<= 300 s`, hard session wall `<= 8 h`), and exchanges
loopback HTTP calls with Launchpad on the same Environment:

1. **Gateway helper → Launchpad:** `POST /api/internal/native-chat/pairing`
   mints a single-use T3 pairing credential explicitly bound to `leaseId` and
   bounded TTLs via `t3 lazurio pairing --ttl <sec>s --lease-id <leaseId>
   --session-ttl <sec>s`.
2. **Launchpad → Gateway helper:** `GET http://127.0.0.1:4182/native-chat/lease/<leaseId>`
   independently confirms the lease server-to-server before minting and during
   periodic enforcement.
3. **Gateway helper → Launchpad:** `POST /api/internal/native-chat/revoke`
   actively revokes matching pairings and sessions on removal/logout and records
   bounded revocation tombstones under the state lock.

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
confirming the lease with the local gateway helper and verifying
`nativeLeaseBinding: true` from `t3 lazurio capabilities`.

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
  `t3 lazurio pairing` (`<= 60 s`, reduced automatically when fewer than `120 s`
  remain before `sessionExpiresAt`).
- **`leaseExpiresAt`**: Launchpad's **effective local lease deadline**, clamped
  to `min(incomingExpiresAt, now + 240 s, sessionExpiresAt)`. Even when the
  gateway helper sends `now + 300 s`, Launchpad clamps and stores `<= now + 240 s`
  to reserve a 60-second enforcement and stream-closure budget inside the 300 s
  decision 0252 ceiling.
- **`sessionExpiresAt`**: Absolute **hard session wall** (`<= now + 8 h`, never
  extended beyond the earliest recorded wall for that `leaseId`).

### Delayed-Redemption TTL Budget

Because T3 Code begins counting `--session-ttl` when a pairing credential is
redeemed rather than when it is minted, Launchpad allocates both TTLs from the
remaining session window using integer floor arithmetic:

```text
totalRemainingSec = min(28800, floor((sessionExpiresAt - now) / 1000))
if totalRemainingSec < 2 -> refuse with 403 { "error": "lease-expired" }
pairingTtlSeconds = min(60, floor(totalRemainingSec / 2))
sessionTtlSeconds = totalRemainingSec - pairingTtlSeconds
```

Launchpad passes both `--ttl <pairingTtlSeconds>s` and
`--session-ttl <sessionTtlSeconds>s` to `t3 lazurio pairing`, guaranteeing
`now + pairingTtlSeconds + sessionTtlSeconds <= sessionExpiresAt` even if the
client redeems the token on its exact final millisecond.

### Error Responses

| Status | Body | Meaning |
| --- | --- | --- |
| `400` | `{ "error": "invalid-request" }` | Missing/non-JSON `Content-Type`, query string present, body empty or `> 4096` bytes, malformed JSON, unknown keys, invalid field format, or out-of-range timestamps |
| `400` | `{ "error": "invalid-lease" }` | Existing active record for `leaseId` has conflicting `subject`, `grant`, or `organization`, or normalized lease fails validation |
| `403` | `{ "error": "denied" }` | Non-loopback peer IP or non-listener `Host` header |
| `403` | `{ "error": "browser-request" }` | Forbidden browser or proxy header present (`Cookie`, `Origin`, `Sec-Fetch-*`, `X-Forwarded-*`) |
| `403` | `{ "error": "lease-unconfirmed" }` | Environment policy denies grant/subject, gateway helper returned `404`/`active !== true`/invalid or mismatched lease, `leaseId` is present in revocation tombstones (`revokedLeases`), or a concurrent revoke arrived before or during minting (in which case the just-minted pairing and any matching sessions are immediately revoked before returning `403`) |
| `403` | `{ "error": "lease-expired" }` | Fewer than `2 s` remain before `sessionExpiresAt`, or the lease deadline passed before acquiring the pre-mint lock |
| `404` | `{ "error": "not-found" }` | Native chat pairing is disabled (public Environment or unconfigured local Environment) |
| `405` | `{ "error": "method-not-allowed" }` | HTTP method is not `POST` |
| `409` | `{ "error": "t3-launcher-missing" }` | `t3` executable not found on `PATH` |
| `500` | `{ "error": "t3-pairing-failed" }` | `t3 lazurio pairing` failed, timed out, or produced invalid output |
| `501` | `{ "error": "t3-native-lease-unsupported" }` | Installed `t3` does not report `nativeLeaseBinding: true` in `t3 lazurio capabilities` |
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
  JSON, unknown keys, field mismatch, or expired/out-of-range instants):
  classified as `unconfirmed`. Pairing requests fail closed with
  `403 { "error": "lease-unconfirmed" }`; background enforcement immediately
  tombstones and revokes the lease's pairings and sessions.
- **`5xx`, network error, or `2 s` timeout:** classified as `unavailable`.
  Pairing requests fail closed with `503 { "error": "helper-unavailable" }`.
  During background enforcement, Launchpad **never** extends `expiresAt` or
  `sessionExpiresAt`; the local UTC wall-clock deadline (`<= 240 s`) revokes
  the lease automatically even during a complete helper/authority outage.

---

## End-to-End `<= 300 s` Revocation Budget & Offline-Wake Startup

To keep total session and stream closure strictly within decision 0252's
300-second limit even if a push-revoke is lost immediately after renewal:

| Component | Budget |
| --- | --- |
| Effective local lease ceiling (`maxEffectiveNativeChatLeaseSeconds`) | `<= 240 s` |
| Background enforcement tick (`nativeChatLeaseEnforceEveryMs`) | `<= 15 s` |
| Concurrent local expiry + helper checks (`2 s`) + T3 CLI revocations (`5 s` per step) | `<= 15 s` |
| T3 linked-thread SSE session re-check window | `<= 30 s` |
| **Total worst-case end-to-end bound** | **`<= 300 s`** |

Enforcement processes already-expired and `revoking: true` leases **first**
before issuing concurrent (`Promise.all`) helper checks for remaining active
leases, so local deadline expiry is never delayed behind helper I/O.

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
