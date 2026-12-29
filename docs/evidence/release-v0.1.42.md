# Ring 0 and the canary stage of v0.1.42, 2026-12-29

**The record of 0.1.42 is `v0.1.42-rc.4` (`c08103cd`):** [`qualification/canary/v0.1.42-rc.4.json`](../../qualification/canary/v0.1.42-rc.4.json), added by the same pull request as this file. Its canary stage ran 2026-12-29 09:11:28Z–09:33:37Z and is green.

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

**The stage runs from 09:11:28Z, when the Launchpad of the last of the six Machines started on the candidate, to the Owner test account's green light at 09:33:37Z.** Three sources cover it together without a gap:

- **The journal of `lazurio-launchpad.service` on every Machine,** read there 09:53:54–09:55:49Z, after the stage. On each Machine the Launchpad started on the candidate at the time in the table and the same process still ran at the reading, with `NRestarts` 0. The one exception is the deliberate restart below. A Launchpad enters Recovery mode only when it starts (`startOrRecover` in `src/launchpad/recovery-mode.ts`). None started between 09:11:28Z and the readings but that one, which came up healthy, so no Machine entered Recovery mode in the stage. A search of each journal since 2026-12-28 23:00Z, before the first Machine received the candidate, found no line about Recovery mode, an uncaught error, a panic or a core dump. In the same reading the CLI on each Machine answered: `update status` running and active `0.1.42-rc.4`, `recover` `healthy` with all five checks `ok`.
- **The apply of #741,** which ended at 09:20:25Z: its checks of the installed Platform and of its Launchpad passed on all four guests of the first server that are in the stage.
- **Readings from outside, 09:27:21–09:33:50Z.** Signed in as the two test accounts, each Environment's own Launchpad was asked every 5 to 11 seconds for `GET /api/recovery` and `GET /api/update/status`. `/api/recovery` serves exactly the result of `lazurio recover` (`src/recover/cli.ts`). A trial minute before them, 09:25:29–09:26:26Z, had the same result in 54 of 54 readings and is not counted.

| Machine | Kind | Launchpad on the candidate, one process since | First reading | Last reading in the stage | Readings | Not ok |
| --- | --- | --- | --- | --- | --- | --- |
| `4cb47f16810a7edb` | work | 09:11:28Z, the last of the six | 09:27:21Z | 09:33:36Z | 54 | 0 |
| `7d3f2189170e39ea` | work | 08:56:40Z | 09:27:21Z | 09:33:28Z | 53 | 0 |
| `9289bc065828421b` | work | 09:04:11Z | 09:27:21Z | 09:33:34Z | 54 | 0 |
| `c04fe553256c9e52` | work | 07:49:14Z, and again from 09:31:34Z after the deliberate restart | 09:27:21Z | 09:33:28Z | 53 | 0 |
| `4550053009501cde` | work | 08:16:22Z | 09:27:21Z | 09:33:27Z | 53 | 0 |
| `bce5a5489ecd7010` | personal | 08:33:23Z | 09:27:21Z | 09:33:36Z | 54 | 0 |

Every one of the 321 readings: running and active `0.1.42-rc.4`, `healthy` with all five checks `ok`, the Launchpad's health on the candidate, `NRestarts` 0. The longest gap on any Machine was 10.7 seconds. Each Machine was read at least twice more after the end, until 09:33:50Z, with the same result.

- **Real work, 09:31:33–09:31:36Z,** on `c04fe553256c9e52`, from a terminal in its Chat: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose at 09:31:34Z; two seconds later `recover` was `healthy` and `update status` on the candidate. The Chat kept running.
- **The smoke test.** The standard suite as the Owner and a member, each run in a clean browser signed in from zero: sign-in, the Environments, Apps, the Chat answered, refusals, sign-out.
  - 09:27:31–09:29:01Z in Czech and 09:29:10–09:30:43Z in English: 17/17 required steps each.
  - 09:32:05–09:33:36Z, after the restart, in Czech: 17/17 again. **Its last step ended at 09:33:36.3Z; the record's `end` is the next whole second.**
  - Two of its 14 optional steps, both the member's, were inconclusive in all three runs: one waits for a role to be withdrawn in an application, the other's network path does not exist.
- **Module starts, 09:28:13–09:30:35Z:** all eight modules with an app started and opened from their tiles on the Owner's and on the member's Work Environment: Knowledgebase, Time Tracker, App access, Presentations, Deals, Release probe, Design system and Mission Control. The other Environments the two accounts can open have no such tile.
- **Recovery issues:** the public repository has none with the label `recovery`, and a search for issues naming `0.1.42-rc.4` found none (09:47Z).

## The Platform's screens in Lazurio Chat (Beta)

Most of 0.1.42 is about them, and the standard suite does not open them inside the Chat. They were tried before the stage, 07:55–08:01Z on `c04fe553256c9e52`, with Lazurio Chat `0.1.18-lazurio.3` on this same candidate: 23 of 23 steps passed, among them Apps, Files, Connections, Settings and Approvals as Chat shows them.

## What this stage does not show

- **How the Environments looked from outside before 09:25:29Z.** The readings from outside began after the last apply. For the time before it, the first 14 minutes of the stage included, there are the journals and each apply's own checks.
- **Slow failures.** The stage has no minimum length and this one is short. `c04fe553256c9e52` had run the candidate for nine hours before the green light, the other five for between 22 and 77 minutes.
- **`4550053009501cde` in use:** it was read, not used. It is not in a test account's list of Environments, so the suite does not open it. After the stage its Chat opened for the Owner test account, whose terminal there gave the journal above.
