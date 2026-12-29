# Ring 0 and the canary stage of v0.1.42, 2026-12-29

**The record of 0.1.42 is `v0.1.42-rc.4` (`c08103cd`):** [`qualification/canary/v0.1.42-rc.4.json`](../../qualification/canary/v0.1.42-rc.4.json), added by the same pull request as this file. Its canary stage ran 2026-12-29 09:11:28Z–10:22:21Z and is green. Complete readings on every Machine begin at 10:15:33Z; the Organization Owner accepted the stage with that gap ([decision](https://github.com/Lazurio/LazurioPlatform/pull/1807#issuecomment-8183408191)).

**This record is not a release.** `main` moved past the candidate before this record (#1800, #1802, #1804), so the final `v0.1.42` is tagged on a release commit whose parent is this record's merge and whose tree is `c08103cd`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. Publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

## The candidate

- Tag `v0.1.42-rc.4` on `c08103cdf64ea58b00fe79e5d86242e54dfc17df`. Release run 52384918093: success on its fifth attempt, published 2026-12-28 22:35:33Z. In the first four attempts only `Build darwin-arm64` did not finish (`cancelled`, no failed step).
- linux-x64: sha256 `78c96ac8ade3045293b403b81b4e29f6e428867971d44d876c09f120f5d009c8`, 114 890 208 B. `lazurio.sigstore.json`: sha256 `8b7194275669db61f00bfecf8bb2fe1fec5611fc44fd15bc77c13aa0aa83fa49`, 11 362 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at `refs/tags/v0.1.42-rc.4` accepts them.
- Qualification `qualify.yml` run 52400379056: success on its thirteenth attempt, 2026-12-29 02:25:50Z. In the twelve attempts before it macOS jobs were `cancelled` and `Qualification evidence` refused the incomplete set; no journey failed.
- Against `v0.1.42-rc.3` it carries #1779, #1782, #1786, #1787, #1789, #1791, #1792, #1794, #1795, #1797, #1798 and #1799.

## The rollout

The same six Machines as for 0.1.41: all five Environments of the pilot Organization and the Owner test account's Personal Environment. They received the candidate in four steps, one server at a time.

- **`c04fe553256c9e52`** (LazurioExampleOrganization/infra#737): merged 00:03:46Z, the apply job 00:04:19–00:25:45Z, this guest done 00:23:59Z: `conformant`. It is the one Environment that runs Lazurio Chat (Beta). A later change of the same server (#738, merged 07:16:08Z) carried its Chats over to Chat (Beta) and did not touch the Platform.
- **`4550053009501cde`** on the second server (#739): merged 08:03:20Z, push run 52478018502, 08:03:36–08:21:38Z: `success`, `healthy`, `conformant`, 37 of 37 checks `pass`.
- **`bce5a5489ecd7010`,** the Personal Environment (#740): applied by its operator 08:27:14–08:36:18Z: `conformant`, 21 of 22 checks `pass`. The one `unknown` is the Owner's own acceptance, which an apply cannot give.
- **The other three guests of the first server** (#741): merged 08:41:53Z, push run 52483912577, the apply job 08:42:26–09:20:25Z: `success`, `conformant`, 139 of 140 checks `pass`. `7d3f2189170e39ea` was done 08:59:26Z, `9289bc065828421b` 09:06:50Z and `4cb47f16810a7edb`, the last of the six, 09:14:48Z. The one `unknown` is a check of the application host; it was `unknown` before this change too, and the server's health reads `degraded` for it.

## The stage

**The stage runs from 09:11:28Z, when the last of the six Machines started on the candidate, to the Owner test account's green light at 10:22:21Z.**

**Its first hour was not measured as G.3 asks.** No Machine answered `update status`, `recover` and `NRestarts` for the record at 09:11:28Z, and the readings from outside cover the time after it only in part. At 10:15:32Z `lazurio-launchpad.service` was therefore restarted on purpose on all six at once, and from then on everything G.3 asks for was measured on every Machine. The Organization Owner accepted the stage with that gap on 2026-12-29 at 11:04:55Z ([decision](https://github.com/Lazurio/LazurioPlatform/pull/1807#issuecomment-8183408191)). What is known about the first hour has [its own section](#the-first-hour-of-the-stage).

Two sources cover the measured part together:

- **The CLI on every Machine,** run in a terminal there by one script on all six at the same time, just before the restart, just after it and at the end: `lazurio update status --json`, `lazurio recover --json` and `systemctl --user show lazurio-launchpad.service`.
- **Readings from outside, 10:13:50–10:22:52Z,** begun before the restart. Signed in as the two test accounts, each Environment's own Launchpad was asked every few seconds for `GET /api/recovery` and `GET /api/update/status`. `/api/recovery` serves exactly the result of `lazurio recover` (`src/recover/cli.ts`).

**The first complete readings, around the deliberate restart.** Before it, at 10:15:32–33Z, all six answered running and active `0.1.42-rc.4`, `healthy` with all five checks `ok`, `NRestarts` 0. Each unit was then restarted once, and each Machine answered again:

| Machine | Kind | Launchpad started | `update status` and `recover` after it | Running and active | `recover` | `NRestarts` |
| --- | --- | --- | --- | --- | --- | --- |
| `4cb47f16810a7edb` | work | 10:15:32Z | 10:15:34.149Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 |
| `7d3f2189170e39ea` | work | 10:15:32Z | 10:15:33.969Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 |
| `9289bc065828421b` | work | 10:15:32Z | 10:15:34.077Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 |
| `c04fe553256c9e52` | work | 10:15:32Z | 10:15:34.045Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 |
| `4550053009501cde` | work | 10:15:32Z | 10:15:34.817Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 |
| `bce5a5489ecd7010` | personal | 10:15:33Z | 10:15:36.291Z, the last of the six | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 |

These are not the start of the stage: the record's `start` is 09:11:28Z, when the last Machine ran the candidate.

**The end of the stage.** After the last suite the same script ran again on all six:

| Machine | Read at | Running and active | `recover` | `NRestarts` | The same process as after 10:15:33Z | Readings from outside, 10:15:37–10:22:21Z | Not ok |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `4cb47f16810a7edb` | 10:22:19.889Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 | yes | 57 | 0 |
| `7d3f2189170e39ea` | 10:22:19.891Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 | yes | 57 | 0 |
| `9289bc065828421b` | 10:22:19.907Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 | yes | 56 | 0 |
| `c04fe553256c9e52` | 10:22:19.909Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 | no, since the deliberate restart below at 10:19:57Z | 57 | 0 |
| `4550053009501cde` | 10:22:20.547Z | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 | yes | 57 | 0 |
| `bce5a5489ecd7010` | 10:22:20.566Z, the last of the six | `0.1.42-rc.4` | `healthy`, 5 of 5 `ok` | 0 | yes | 57 | 0 |

The green light was given on this last answer; the record's `end` is the next whole second.

Every one of the 341 readings from outside between 10:15:37Z and 10:22:21Z: running and active `0.1.42-rc.4`, `healthy` with all five checks `ok`, the Launchpad's health on the candidate, `NRestarts` 0. The longest gap on any Machine was 11.8 seconds. The 96 readings before that and the 30 after it had the same result.

- **Real work, 10:19:56–10:19:59Z,** on `c04fe553256c9e52`, from a terminal in its Chat: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose at 10:19:57Z; two seconds later `recover` was `healthy` and `update status` on the candidate. The Chat kept running.
- **The smoke test.** The standard suite as the Owner and a member, each run in a clean browser signed in from zero: sign-in, the Environments, Apps, the Chat answered, refusals, sign-out.
  - 10:16:10–10:17:44Z in Czech and 10:17:55–10:19:28Z in English: 17/17 required steps each.
  - 10:20:19–10:22:01Z, after the restart, in Czech: 17/17 again.
  - Two of its 14 optional steps, both the member's, were inconclusive in all three runs: one waits for a role to be withdrawn in an application, the other's network path does not exist.
- **Module starts, 10:16:59–10:17:45Z:** all eight modules with an app started and opened from their tiles on the Owner's and on the member's Work Environment: Knowledgebase, Time Tracker, App access, Presentations, Deals, Release probe, Design system and Mission Control. The other Environments the two accounts can open have no such tile.
- **Recovery issues:** the public repository has none with the label `recovery`, and a search for issues naming `0.1.42-rc.4` found none (10:23Z).

## The first hour of the stage

From 09:11:28Z to 10:15:33Z there are no complete readings on every Machine, and the start edge at 09:11:28Z was never measured. This is the gap the Organization Owner accepted. What was read about that time shows no fault:

- **The journal of `lazurio-launchpad.service` on every Machine,** read there 09:53:54–09:55:49Z: the Launchpad had started on the candidate at the time below and the same process still ran, with `NRestarts` 0. A Launchpad enters Recovery mode only when it starts (`startOrRecover` in `src/launchpad/recovery-mode.ts`). A search of each journal since 2026-12-28 23:00Z, before the first Machine received the candidate, found no line about Recovery mode, an uncaught error, a panic or a core dump.
- **The same processes until the deliberate restart:** the CLI on each Machine showed the same start time at 10:15:32–33Z, `NRestarts` 0.

  | Machine | On the candidate, one process since |
  | --- | --- |
  | `4cb47f16810a7edb` | 09:11:28Z, the last of the six |
  | `7d3f2189170e39ea` | 08:56:40Z |
  | `9289bc065828421b` | 09:04:11Z |
  | `c04fe553256c9e52` | 07:49:14Z, and again from 09:31:34Z after a deliberate restart |
  | `4550053009501cde` | 08:16:22Z |
  | `bce5a5489ecd7010` | 08:33:23Z |

- **From outside, 09:27:21–09:33:37Z:** 321 readings, all on the candidate and `healthy`; three suites with 17/17 required steps each; the same eight modules on both Environments; one deliberate restart, healthy after two seconds.

## The Platform's screens in Lazurio Chat (Beta)

Most of 0.1.42 is about them, and the standard suite does not open them inside the Chat. They were tried before the stage, 07:55–08:01Z on `c04fe553256c9e52`, with Lazurio Chat `0.1.18-lazurio.3` on this same candidate: 23 of 23 steps passed, among them Apps, Files, Connections, Settings and Approvals as Chat shows them.

## What this stage does not show

- **The start edge at 09:11:28Z,** and how the Environments looked from outside until 09:27:21Z and between 09:33:37Z and 10:13:50Z. For that time there are the journals and each apply's own checks.
- **Slow failures.** The stage has no minimum length; the part measured on every Machine took seven minutes. `c04fe553256c9e52` had run the candidate for ten hours before the green light, the other five for between 70 minutes and two hours.
- **`4550053009501cde` in use:** it was read, not used. It is not in a test account's list of Environments, so the suite does not open it. Its Chat opened for the Owner test account, whose terminal there gave the answers above.
