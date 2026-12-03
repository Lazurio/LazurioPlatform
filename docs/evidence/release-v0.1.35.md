# Ring 0 and the canary stages of v0.1.35, 2026-12-03

**No candidate of 0.1.35 has a passing canary record yet.** This file records the stages run so far, so that the next candidate starts from what they showed. It contains no record under `qualification/canary/`.

The last stage ran over `v0.1.35-rc.4` and is **not green**:
- A required step of the main path failed: a module opened from its tile showed the browser's error page (#1401).
- One reading of `/api/recovery`, 8 seconds after the last activation, answered `broken` (#1400).

The release owner decided that no final is cut from rc.4 and that no further candidate is cut from the same source (HumanAndMachine-ai/Machines#1768, 2026-12-03 07:56Z). The next candidate comes from `main` with fixes for #1400 and #1401.

**Regression.** Neither finding comes from a change since `v0.1.34`:
- `src/recover/` and `src/update/`, the self-check included, are unchanged between `v0.1.34` and `e9c85278`.
- The Platform's module start (`src/modules/systemd-user-runner.ts`) is unchanged.
- Whether the entry in front of the module changed with the Machines release of the lane (v0.12.281 at 0.1.34's rollout, v0.12.287 now) is not established.

## The candidates

All three Ring 0 candidates have the same source, `e9c85278`. It is `main` where every check of `check.yml` passed on Linux and macOS (2026-12-02 21:53:16Z).

Against `v0.1.34` it carries:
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
