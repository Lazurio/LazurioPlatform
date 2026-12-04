# Ring 0 and the canary stages of v0.1.35, 2026-12-03 and 2026-12-04

**The record of 0.1.35 is `v0.1.35-rc.6` (`48218c10`):** [`qualification/canary/v0.1.35-rc.6.json`](../../qualification/canary/v0.1.35-rc.6.json), added by the same pull request as this file. Its canary stage ran 2026-12-03 23:45:21–23:59:13Z and is green.
- **The start was read at the switch:** every Machine was observed continuously from before the last activation.
- **Every required step passed.**
- **No reading had a failed check.**

**This record is not a release.** `main` moved past the candidate before this record, so the final `v0.1.35` is not tagged at this record's merge. It is tagged on a release commit:
- its parent is that merge;
- its tree is `48218c10`'s outside `qualification/` and `docs/evidence/`. The `qualified` job of `release.yml` refuses any other tree.

The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The earlier stages** over the candidates from `e9c85278` (rc.2, rc.3, rc.4) did not count. They are kept below so that each finding has its evidence:
- **rc.4's stage was not green, for two reasons:**
  1. One reading of `/api/recovery`, 8 seconds after the last activation, answered `broken`. The probe met a Folder change in flight (#1400). This is fixed by #1402.
  2. A required step failed because the test station's own network changed under the browser, while unrelated Docker builds ran there (#1401, a finding of the test harness, fixed in it, not in the product).

  The release owner cut no final from rc.4 and no further candidate from its source (HumanAndMachine-ai/Machines#1768, 2026-12-03 07:56Z).
- **Regression.** Neither finding comes from a change since `v0.1.34`. `src/recover/` and `src/update/`, the self-check included, are unchanged between `v0.1.34` and `e9c85278`.

## The candidates

rc.2, rc.3 and rc.4 have the source `e9c85278`, `main` where every check of `check.yml` passed on Linux and macOS (2026-12-02 21:53:16Z). Against `v0.1.34` it carries:
- **#1383:** when Buddy's window does not load, the Launchpad says both likely causes and offers Buddy's own page in a new tab; back on the page, the window opens without a reload. Instructions `base-instructions-166`.
- **#1389:** the Folder skill `oponentura`, instructions `base-instructions-168`.
- **#1390:** no vertical overscroll on the root, the tour's ring under the page head, Komunikace agentů's own icon.
- **#1273:** the Marketplace app templates.
- **Other changes:** #1378, #1376, #1363, #1375, and the decision texts #1369, #1380 and #1385.

| Candidate | Why it was cut | Its stage |
| --- | --- | --- |
| `v0.1.35-rc.2` | the first candidate from `e9c85278` | rolled (#511, #515) before its qualification passed (01:40Z); two stages ran, neither counts |
| `v0.1.35-rc.3` | to roll the qualified candidate after its qualification | qualification 04:16:14Z; rolled through #525 and #524; its stage read `recover` only after the last activation (below) |
| `v0.1.35-rc.4` | to read every Machine at the stage's start edge | below; not green |
| `v0.1.35-rc.5` | `main` `01f00a86` with #1402 (for #1400), #1405 and #1399 | its release check failed on a timing test (#552); the release owner chose the test's fix over a rerun |
| **`v0.1.35-rc.6`** | `main` `48218c10`: rc.5's source and the test's fix (#1406) | **the record** (below) |

**rc.6 against `e9c85278`** also carries:
- #1402: `recover` reads a Folder change in flight again (#1400);
- #1405: a `bw` that failed is not reported as a locked vault (#1404);
- #1406: a test waits for state (#552);
- #1399: a custom MCP server whose save fails is not left half-saved;
- #1372: `base-instructions-169`;
- #1387 and #1396.

The rendered Folder changes again (instructions 168 → 169), so the transfer test is repeated on rc.6.

## The rc.6 stage, the record

### The candidate

- **Tag and release:** tag 11:25:31Z on `main` `48218c10`.
  - `check.yml` was green with macOS at 11:24:51Z.
  - Release run 47095802467 passed its source check on the first attempt and was published at 11:38:58Z after the release owner's approval.
- **Files:** linux-x64 sha256 `713e6704…`, 103 294 432 B, and `lazurio.sigstore.json` sha256 `ba6cabcb…`, 11 788 B.
  - All three binaries match `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- **Qualification:** `qualify.yml` run 47097895742, all 14 jobs, **11:45:45Z**. It ran before either lane was planned.

### The rollout

Both lanes were planned after the qualification passed. Their merge marks linked it and carried the custody check that Machines v0.12.288 requires for gateways with a native entry and an account relay.

- **The four Environments of the pilot Organization** (LazurioExampleOrganization/infra#542), after login step 1 and the Ring 0 acceptance of MausBot `.9`:
  - Its CI Plan has 33 actions, `update` and `verify` only, and reconciles the four guests with a Platform.
  - The custody of its gateways matched the declaration: five names for the two guests with a native entry, four for the others.
  - It was merged at 22:24:33Z after an independent review on the exact head.
  - Push run 47217032639 applied it 22:25:09–22:58:42Z: `success`, `complete`, `healthy`, `conformant`, 135 of 135 checks.
- **The Owner test account's Personal Environment** (#537):
  - It was merged at 23:03:48Z after:
    - an independent review on the exact head;
    - the owner's consent with the Plan digest;
    - a fresh Plan-only.
  - The station applied it 23:38:44–23:48:40Z, `success` and `conformant`. Only its two user-acceptance checks stayed open.

### Observation and the start edge

Observation started before #537's apply, on three paths. **No reading on any path had a failed check.**

| Path | How often | Ran | Readings |
| --- | --- | --- | --- |
| Operator SSH on the last Machine (`bce5a5489ecd7010`): `update status`, `recover --json` (every check and the `/health` version), the Launchpad unit | about every 3 s | 23:37:41–23:59:09Z | 418, all healthy from the start on |
| Operator SSH on the Owner's Work Environment (`4cb47f16810a7edb`), the same | about every 3 s | 23:37:37–23:59:10Z, no gap over 15 s | 515, all healthy |
| Every Machine through its own Launchpad, as the test accounts | every 10 s | 23:38:19–23:51:12Z, then the readings of step 1 from 23:51:26Z | every in-scope reading after the start healthy |

- **23:45:21Z, the start:**
  - The Launchpad unit of `bce5a5489ecd7010`, the last Machine, started on the candidate.
  - The operator reading in the same second showed:
    - `running` and `active` 0.1.35-rc.6;
    - `recover` healthy with all five checks `ok`;
    - `/health` 0.1.35-rc.6, `NRestarts` 0.

  This is the stage's start by `docs/recovery-mode.md` G.3: the last Machine runs the candidate, proven by `update status` and a healthy Launchpad, read at that moment.
- **At the same edge, the four work Machines:** they were on the candidate since #542, healthy at 23:45:19Z and at 23:45:29Z, and in every reading after.
- **From the start to the end:**
  - The last Machine kept that one start of its unit, with `NRestarts` 0 in 270 readings.
  - The Owner's Work Environment's unit started again only for the deliberate restart of step 2.

### The steps

1. **Readings after the apply, 23:51:26–23:52:06Z:** every in-scope Machine had `recover` healthy, the candidate running, active and served, and `NRestarts` 0. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 23:52:14–23:52:23Z**, over its operator SSH entry:
   - `lazurio --version`: 0.1.35-rc.6, commit `48218c10`;
   - `lazurio machine folder-refresh`: `unchanged`;
   - a deliberate restart of the Launchpad unit at 23:52:14Z, then `active/running` with `NRestarts` 0;
   - `lazurio recover --json` at 23:52:22Z: healthy, all five checks `ok`;
   - `lazurio doctor` before and after: `broken` on the test account's missing tool, as for 0.1.24 to 0.1.34;
   - no failed unit.
3. **`suite both`:** 17 of 17 required steps passed. Optional: 8 passed and 1 was INCONCLUSIVE (a denied check whose network path failed), as before.
4. **The main path, 23:53:48–23:55:21Z:** 19 of 19 required steps passed.
   - The Knowledgebase and the Design system started and opened from their tiles.
   - Each Work Environment's chat answered.
   - The optional `marketplace` step failed for each account, as in the records of 0.1.30 to 0.1.34.
5. **The tiles on every Environment each account lists:** 12 of 12 required and 10 of 10 optional steps passed.
6. **The frame as the Owner test account:** 12 of 12 required steps passed. Its own Environments and Buddy's page showed no frame at any moment.
7. **End readings, 23:58:25–23:59:05Z:** the same as step 1, 12 of 12 required steps passed.
8. **Recovery issues:** none open with the label `recovery`.
9. **End:** `2026-12-03T23:59:13Z`, the green light.

**The harness this time:**
- The smoke-test skill marks a step inconclusive only when the page it judges failed on a change of the station's network (#1401). No step needed it.
- No Docker build ran on the station during the stage.

### Per Machine, at both edges

Each cell is one timestamped reading of `lazurio recover --json`. The paths:
- **(CLI):** the command on the Machine over its operator SSH entry.
- **(API):** `GET /api/recovery` of the Machine's own Launchpad, as the test account.

The API is the same result by the product's contract: `src/recover/cli.ts` `recoverySource` ("What a Launchpad serves as `GET /api/recovery`: exactly `lazurio recover --json --folder <its Folder>`") and `docs/recovery.md` "`GET /api/recovery` returns exactly the object `lazurio recover --json --folder …`".

Every reading below is `healthy` with all five checks `ok` (`update-state-invalid`, `folder-state`, `self-check-failed`, `launchpad-unit`, `launchpad-health`), `running` and `active` 0.1.35-rc.6, `/health` 0.1.35-rc.6 and `NRestarts` 0.

| Machine | Kind | Start edge (from 23:45:21Z) | End edge (to 23:59:13Z) |
| --- | --- | --- | --- |
| `bce5a5489ecd7010` | personal (the Owner's), the last Machine | 23:45:21Z (CLI), 23:45:29Z (API) | 23:58:25Z (API), 23:59:09Z (CLI) |
| `4cb47f16810a7edb` | work (the Owner's) | 23:45:22Z (CLI), 23:45:29Z (API) | 23:58:30Z (API), 23:59:10Z (CLI) |
| `7d3f2189170e39ea` | work (Prostředí služeb) | 23:45:29Z (API) | 23:58:34Z (API) |
| `9289bc065828421b` | work (Team Environment) | 23:45:29Z (API) | 23:59:00Z (API) |
| `c04fe553256c9e52` | work (the member's) | 23:45:29Z (API) | 23:59:05Z (API) |

**Between the edges:**
- every API reading of each Machine, every 10 s to 23:51:12Z, was the same, and so were the step readings at 23:51:26–23:52:06Z;
- every CLI reading of the two Machines read over SSH, about every 3 s, was the same.

**On the Chat:** the personal Machine runs Chat `0.1.10-lazurio.6`, and its lane pins `0.1.10-lazurio.4` as a minimum.

**Not in scope:**
- the release owner's own Personal Environment;
- the member test account's Personal Environment, on 0.1.34, whose reading fails as in the records of 0.1.30 to 0.1.34.

## The rc.4 stage

### The candidate

- **Tag and release:** tag 05:53:35Z, release run 47045910310, published 06:26Z.
  - Its source check passed on the second attempt. The first failed in `tests/computers-broker.test.ts:333`, where the broker writes the audit's `connected` line after it accepts agents (#1240).
  - The release owner allowed one rerun and no second.
- **Files:** linux-x64 sha256 `86c607ff…`, 103 273 952 B, and `lazurio.sigstore.json` sha256 `e3b2fbff…`, 11 788 B.
  - All three binaries match `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- **Qualification:** `qualify.yml` run 47049975812, all 14 jobs, **06:27:56Z**. It ran before either lane was planned.

### The rollout

- **The four Environments of the pilot Organization** (LazurioExampleOrganization/infra#526):
  - Its CI Plan has 34 actions, `update` and `verify` only, and reconciles every guest.
  - It was merged at 06:45:00Z after an independent review on the exact head.
  - Push run 47052428260 applied it 06:45:42–07:24:19Z: `success`, `complete`, `conformant`, 135 of 135 checks.
- **The Owner test account's Personal Environment** (#527):
  - Before its merge at 07:26:59Z it had an independent review, the owner's consent with the Plan digest and a fresh Plan-only.
  - The station applied it 07:29:11–07:39:52Z: `success` and `conformant`. Only its two user-acceptance checks stayed open.

### Observation from before the last activation

Observation started before the apply of #527, on three paths:

| Path | What | How often | Ran |
| --- | --- | --- | --- |
| Operator SSH on the last Machine (`bce5a5489ecd7010`) | `lazurio update status --json`, `lazurio recover --json` (every check and the `/health` version), the Launchpad unit's state, `NRestarts`, `ActiveEnterTimestamp`, invocation id | about every 3 s | 07:28:14–07:53:33Z, without a gap |
| Operator SSH on the Owner's Work Environment (`4cb47f16810a7edb`) | the same | about every 3 s | 07:28:09–07:42:31Z and 07:42:50–07:50:45Z |
| Every Machine through its own Launchpad, as the test accounts | `/api/recovery` and `/api/update/status` | every 10 s | 07:28:46–07:42:32Z |

### The start edge

- **07:36:18Z:** the Launchpad unit of `bce5a5489ecd7010` stopped and started on the candidate. It was the only start of that unit in the stage.
- **07:36:20Z:** the first operator reading after it showed:
  - `running` and `active` 0.1.35-rc.4;
  - `recover` healthy with all five checks `ok`;
  - `/health` 0.1.35-rc.4, `NRestarts` 0.

  This is the stage's start by `docs/recovery-mode.md` G.3: the last Machine runs the candidate, proven by `update status` and a healthy Launchpad.
- **At the same edge, the four work Machines:** their readings at 07:36:16Z and 07:36:26Z had `recover` healthy, the candidate active and served, and `NRestarts` 0. They stayed so in every reading after.
- **07:36:26Z: the finding of #1400.** `/api/recovery` of `bce5a5489ecd7010` answered `broken`, with `self-check-failed: failed` and every other check `ok`:
  - `/health` was 0.1.35-rc.4 and the unit `active/running` with `NRestarts` 0;
  - the CLI on the same Machine answered healthy at 07:36:24Z and 07:36:28Z;
  - from 07:36:36Z every reading of `/api/recovery` was healthy.

  No Recovery mode and no restart followed. The check's context was not recorded, so its cause is not established.
- **From the start to 07:53:33Z:** the operator path read `bce5a5489ecd7010` in 124 readings to 07:42:51Z and in 202 more after. Every one was healthy on the candidate, from the same invocation, with `NRestarts` 0.

### The gap in observation

The stage script read the apply's exit code 2 (success, user acceptance pending) as a failure. It stopped the observation through the Launchpads at 07:42:32Z and the Work Environment's operator watch at 07:42:31Z.

The thread started both again at once. Observation therefore has these gaps:
- through the Launchpads, 07:42:32Z to the next readings at 07:43:05Z;
- on the Work Environment's operator path, 07:42:31Z to 07:42:50Z.

The last Machine's operator watch has no gap.

### The steps after the activation

1. **Readings, 07:43:05–07:43:47Z:** every in-scope Machine had `recover` healthy, the candidate running, active and served, and `NRestarts` 0. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 07:43:54–07:44:04Z**, over its operator SSH entry:
   - `lazurio --version`: 0.1.35-rc.4, commit `e9c85278`;
   - `lazurio machine folder-refresh`: `unchanged`;
   - a deliberate restart of the Launchpad unit at 07:43:55Z, then `active/running` with `NRestarts` 0;
   - `lazurio recover --json` at 07:44:03Z: healthy, all five checks `ok`;
   - `lazurio doctor` before and after: `broken` on the test account's missing tool, as for 0.1.24 to 0.1.34;
   - no failed unit.
3. **`suite both`:** 17 of 17 required steps passed.
4. **The main path, 07:45:20–07:47:00Z: 18 of 19 required steps passed. Failed: `module:Design system` for the Owner test account (#1401).**
   - The tile was clicked at 07:45:28Z while the module was not running, and its unit started at 07:45:29Z.
   - At 07:45:36Z the new tab showed the browser's error page: host `chromewebdata`, HTTP 0, no title.
   - The Knowledgebase, opened the same way 9 s earlier, worked.
   - The Machine's user journal has no error at that time.
   - The optional `marketplace` step failed for each account, as in the records of 0.1.30 to 0.1.34.
5. **The tiles on every Environment each account lists:** 12 of 12 required and 10 of 10 optional steps passed.
6. **The frame as the Owner test account:** 12 of 12 required steps passed.
7. **End readings, 07:49:59–07:50:39Z:** the same as step 1, 12 of 12 required steps passed.
8. **Recovery issues:** none open with the label `recovery`. The stage ended at 07:50:46Z.

**Diagnosis after the stage.** It was not a rerun. At 07:51:54Z the Work Environment's Launchpad was restarted, and at 07:52:06Z the module's unit was stopped. The same account then opened the same tile. The module opened in 2.2 s with HTTP 200. The failure did not repeat; its cause is not established.

### Per Machine at the start edge

`recover` is `/api/recovery` with all five checks, or `lazurio recover --json` on the operator path. `update` is `running` / `active`, and `/health` is the Launchpad's own version.

| Machine | Kind | At the edge (07:36:16–07:36:26Z) | In the end readings |
| --- | --- | --- | --- |
| `bce5a5489ecd7010` | personal (the Owner's) | operator path 07:36:20Z: `recover` healthy, `update` 0.1.35-rc.4 / 0.1.35-rc.4, `/health` 0.1.35-rc.4, `NRestarts` 0. Launchpad 07:36:26Z: `broken` (`self-check-failed`); healthy from 07:36:36Z | healthy on 0.1.35-rc.4, `NRestarts` 0 |
| `4cb47f16810a7edb` | work (the Owner's) | healthy on 0.1.35-rc.4, `NRestarts` 0 | the same; the module failure of step 4 |
| `c04fe553256c9e52` | work (the member's) | the same | the same |
| `7d3f2189170e39ea` | work (Prostředí služeb) | the same | the same |
| `9289bc065828421b` | work (Team Environment) | the same | the same |

**Not in scope:**
- the release owner's own Personal Environment;
- the member test account's Personal Environment, on 0.1.24, whose reading fails as in the records of 0.1.30 to 0.1.34.

## The rc.3 stage

`v0.1.35-rc.3` was rolled after its qualification (04:16:14Z) through #525 (04:32:11–05:04:13Z) and #524 (05:07:10–05:16:47Z). The last activation was at **05:13:30Z**, on `bce5a5489ecd7010`.

Its stage ran 05:17:16–05:25:08Z with the same steps, and every required step passed. It read `recover` first at 05:17:16Z, 3 min 46 s after the last activation. The unit's single start and the apply's own readings cannot replace a reading at that edge (#1398, reviews 6164275681 and 6164364469), so this stage is not a record either.

## The rc.2 stages

Two stages ran over rc.2, at 01:25:49–01:33:41Z and at 03:28:13–03:36:10Z. Both followed a rollout that preceded rc.2's qualification, so neither counts.

## The Brain transfer test

0.1.35 changes the rendered Folder (#1383, #1389), so its final waits for the transfer test.
- It passed on `0.1.35-rc.2` on 2026-12-03 between 00:50 and 01:20Z.
- For rc.3 and rc.4, read-only checks established the same commit, instructions revision, tone, gbrain pin and running Chat.

Zkouška i čtení běžely na Bobovi se zkušebním Chatem `0.1.10-preview.20261202.2`, ne s pinem lany `0.1.10-lazurio.4`.

Whether the test would pass the same with the stable Chat people run is not established. A candidate from a new source repeats the test (HumanAndMachine-ai/Machines#1768, 07:56Z).

**For rc.6** the test is repeated after the canary stage, on the Chat that runs on the Owner test account's Personal Environment.
- **The running Chat:** `0.1.10-lazurio.6`, a published stable release. The stage read it from the Environment's own `/.well-known/t3/environment` at 23:51:26Z and 23:58:25Z.
- **The lane's pin:** `t3` `0.1.10-lazurio.4`. The Chat moved past the pin outside the lane on 2026-12-03 around 19:23Z.
- **Why the apply still ended `conformant`:** Machines keeps the pinned T3 as a minimum and keeps a newer one. The lane's readback reports `personal-t3: pass` without the running version (HumanAndMachine-ai/Machines#1800).
- **The coordinator of the release named `0.1.10-lazurio.6` for the test in advance** (HumanAndMachine-ai/Machines#1786, 2026-12-04 00:04Z).

Its result is added here before the final is tagged.
