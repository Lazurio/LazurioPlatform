# Ring 0 and the canary stage of v0.1.41, 2026-12-27

**The record of 0.1.41 is `v0.1.41-rc.5` (`5fd7e5e1`):** [`qualification/canary/v0.1.41-rc.5.json`](../../qualification/canary/v0.1.41-rc.5.json), added by the same pull request as this file. Its canary stage ran 2026-12-27 11:52:33Z–12:11:05Z and is green.

**This record is not a release.** `main` moved past the candidate before this record, so the final `v0.1.41` is tagged on a release commit whose parent is this record's merge and whose tree is `5fd7e5e1`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. Publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

## The candidate

- Tag `v0.1.41-rc.5` on `5fd7e5e1430a5ab5cc1f7178a9c57af994fbaf92`. Release run 51960771986: success on its third attempt, published 2026-12-26 15:25:56Z. In the first two attempts only `Build darwin-arm64` did not finish (`cancelled`, no failed step).
- linux-x64: sha256 `63e3b54ae670505469eec3bc42a0839838061fd0f0d3f6245e6588dcacbdc55e`, 112 940 512 B. `lazurio.sigstore.json`: sha256 `6f908b7f04d98deb4c8f7291e24dd91733f9134bf9c555b439724289e29b2304`, 11 597 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at `refs/tags/v0.1.41-rc.5` accepts them.
- Qualification `qualify.yml` run 51967959851: success on its seventh attempt, 2026-12-26 17:21:53Z. In the six attempts before it, journeys on `macos-15` were `cancelled` and `Qualification evidence` refused the incomplete set; no journey failed.
- Against `v0.1.41-rc.4` it carries #1709, #1713, #1711, #1537, #1714, #1717 and #1723.

## The rollout

The pilot Organization has five Environments. **`4550053009501cde` is in a canary record for the first time:** the scope is every Environment of the Organization (`docs/recovery-mode.md`, G.3), and no decision in the register leaves it out. The records up to 0.1.39 did not list it.

- **Four guests on the first server** (LazurioExampleOrganization/infra#703): merged 10:34:45Z, push run 52095698546, the apply job 10:35:02–11:32:49Z: `success`, `conformant`, 138 of 139 checks `pass`. The one `unknown` is a check of the application host, which this change did not touch; it was `unknown` before it too.
- **`4550053009501cde` on the second server** (#704): merged 11:39:27Z, push run 52102924753, 11:39:42–11:58:14Z: `success`, `healthy`, `conformant`, 37 of 37 checks `pass`. It went from `0.1.36-rc.2` straight to the candidate.
- **The Owner test account's Personal Environment** ran the candidate since 2026-12-26 and was not changed.
- **First reading on the candidate:** `7d3f2189170e39ea` 10:53:47Z, `9289bc065828421b` 11:04:26Z, `c04fe553256c9e52` 11:14:54Z, `4cb47f16810a7edb` 11:26:00Z, `4550053009501cde` 11:52:33Z.
- **Why #703 took 58 minutes and the lane's previous apply (#693) 24:** guests are reconciled one at a time. This time there were four, 11.1, 10.5, 11.4 and 11.1 minutes; #693 had two, 8.2 and 4.0 minutes, the second a smaller application host. `7d3f2189170e39ea` was in both and took about 3 minutes longer now; this time it also received a new Platform, which #693 did not change. No step stalled.

## The stage

**The stage runs from 11:52:33Z, the first reading of the last in-scope Machine on the candidate, to the Owner test account's green light at 12:11:05Z.** One uninterrupted window of readings, 10:37:02–12:12Z, covers it with both edges inside.

- **How it was read.** Signed in as the two test accounts, each Environment's own Launchpad was asked every 5 to 10 seconds for `GET /api/recovery` and `GET /api/update/status`. `/api/recovery` serves exactly the result of `lazurio recover` (`src/recover/cli.ts`). On the Personal Environment the CLI itself was read too, at 12:09:18Z and 12:09:39Z, with the same result.
- **The edges:**

  | Machine | Kind | Start edge | End edge | Readings | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | 11:52:39Z | 12:11:02Z | 240 | 0 |
  | `7d3f2189170e39ea` | work | 11:52:36Z | 12:11:00Z | 240 | 0 |
  | `9289bc065828421b` | work | 11:52:36Z | 12:11:02Z | 237 | 0 |
  | `c04fe553256c9e52` | work | 11:52:36Z | 12:11:05Z | 238 | 0 |
  | `4550053009501cde` | work | 11:52:33Z | 12:11:03Z | 228 | 0 |
  | `bce5a5489ecd7010` | personal | 11:52:35Z | 12:11:02Z | 231 | 0 |

  Every one of the 1 414 readings: running and active `0.1.41-rc.5`, `healthy` with all five checks `ok`, the Launchpad's health on the candidate, `NRestarts` 0. The longest gap on any Machine was 9 seconds.
- **Real work, 12:09:28–12:09:40Z,** on the Personal Environment: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose at 12:09:29Z; ten seconds later `recover` was `healthy` and `update status` on the candidate. Earlier canaries did this on the Owner's Work Environment; this time no permitted SSH path led there. G.3 asks for at least one Machine.
- **The smoke test.** Each run in a clean browser signed in from zero.
  - 11:58:55–12:02:10Z: the standard suite as the Owner and a member, in Czech and in English, 17/17 required steps each: sign-in, the Environments, Apps, the chat answered, refusals, sign-out. Two optional steps of the member were inconclusive in both: one waits for a role to be withdrawn in an application, the other's network path does not exist.
  - 12:02:10–12:07:18Z: module starts, the Marketplace, connections and the Apps of every listed Environment, see below.
  - 12:09:56–12:11:04Z, after the restart: the suite again as the Owner, 7/7 required and 6/6 optional steps. **Its last step ended at 12:11:04.5Z; the record's `end` is the next whole second.**
- **Module starts:** Knowledgebase and "Design system" on the Owner's Work Environment and Knowledgebase on the member's started and opened from their tiles under the candidate.
- **Recovery issues:** the public repository has none with the label `recovery`, and a search for issues naming `0.1.41-rc.5` found none (12:11Z).

## What did not go as planned

- **The readings stopped before #703 was merged,** 10:28:46–10:37:02Z, because the reading process ended with the agent's turn. The merge (10:34:45Z) and the first minutes of the apply fall into that gap. It ended before any guest changed (the first at 10:46Z) and more than an hour before the stage. Versions and `NRestarts` were the same before and after it.
- **One `503` on `c04fe553256c9e52`** at 11:14:48Z, while its Launchpad was switching to the candidate; `healthy` on the candidate six seconds later. Before the stage.
- **Nine requests to `/api/recovery` without an answer within 8 seconds,** 10:44:40–10:47:45Z, on four Environments, three of them not part of #703; `/api/update/status` answered in the same moment every time. The reading machine was overloaded then (load average 53 on 24 processors), which is the likely cause. The Launchpad journals of the two Personal Environments show no start, error or Recovery line in those minutes. Before the stage.
- **Two steps of an older helper script did not pass, both because of the script.** Its chat step looks for an English button label and the Owner's Chat is in Czech; the standard suite asked the same Chat three times and it answered. Its optional Marketplace step compares with an old list of versions, as in 0.1.38 and 0.1.39; the Marketplace answered from the registry with 8 offers.
- **Journals.** The journal of `lazurio-launchpad.service` was read on the Personal Environment for 10:20–12:11Z: its only start is the deliberate restart; no crash, no Recovery mode. **It was not read on the five Work Environments,** because no permitted path led there during the stage. G.3 does not ask for it; what it asks for is in the readings above.
- **`4550053009501cde` was read, not used:** it is not in a test account's list of Environments, so the suite does not open it.

## Approval before sending (#1717)

The change that the final release tells people about was tried separately with a real scheduled task in Claude Code, on the candidate's program and instructions, 09:08–09:28Z the same day. With approval on, 0 of 24 runs sent the message; with approval off, 12 of 12 did. It ran in a separate test Folder, not on an Environment of this canary, in Czech only. Two preparatory runs and six runs of a flawed first design are not counted.
