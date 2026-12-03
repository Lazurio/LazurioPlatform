# Ring 0 and the smoke test of v0.1.35-rc.3, 2026-12-03

`v0.1.35-rc.3` (`e9c85278`) is the candidate for the final `v0.1.35`. It is `main` at `e9c85278`, where every check of `check.yml` passed on Linux and macOS and completed on GitHub before the tag (2026-12-02 21:53:16Z).

It has the same source as `v0.1.35-rc.2`:
- **rc.2 was rolled before its qualification passed.** Its Ring 0 applies ran 23:50–00:48Z, its qualification only at 01:40Z. A canary stage over rc.2 therefore did not show the order G.3 requires.
- **Rolling the same pins again would only have verified most Machines.** The lane's first Plan for that reconciled only one guest, which the reviewer does not accept as a rollout (#1398, review 6163355373, answer 2).
- **So the release owner chose a new candidate from the same source** (HumanAndMachine-ai/Machines#1768, 2026-12-03 03:57Z). `v0.1.35-rc.1` (`fa0a980e`) ran only on the Owner test account's Personal Environment. The final is cut from rc.3.

Against `v0.1.34` it carries:

- **#1383:** when Buddy's window does not load, the Launchpad says both likely causes (not signed in to Buddy, or the tailnet off) and offers Buddy's own page in a new tab; back on the page, the window opens without a reload. Instructions `base-instructions-166`.
- **#1389:** the Folder skill `oponentura`: the opponent designs its own way before it sees the author's, the author compares both, and a list of what to delete is required (F14, addendum of 2026-12-02). Instructions `base-instructions-168`.
- **#1390:** three fixes of the Launchpad's page: no vertical overscroll on the root, the tour's ring stays under the page head, Komunikace agentů has its own icon.
- **#1273:** the Marketplace app templates.
- **Other changes:**
  - #1378 (the shell contract keeps Buddy's origin whatever the network);
  - #1376 (the offline guide's worker in Firefox);
  - #1363 (Buddy GEN4's sign);
  - #1375 (stack profiles 2027.05);
  - decision texts #1369, #1380 and #1385.

**The order of this record:**
1. The qualification of rc.3 passed (04:16:14Z).
2. Then the candidate was rolled to every in-scope Machine through its pinning path. The last Machine started running it at **05:13:30Z**, inside the apply that finished at 05:16:47Z.
3. From that moment the canary stage ran, 05:13:30Z to 05:25:08Z, including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green.

The record is [`qualification/canary/v0.1.35-rc.3.json`](../../qualification/canary/v0.1.35-rc.3.json), added by the same pull request as this file. Machines are opaque ids under the key of the earlier records, kept only at the station, so every Machine keeps the id it had there.

**This record is not a release.** `main` moved past the candidate before this record (among others #1372, #1387, #1396), so the final `v0.1.35` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `e9c85278`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The Brain transfer test.** 0.1.35 changes the rendered Folder (#1383, #1389), so the final waits for the transfer test. In the words of its owner:

> Zkouška přenosu do Brainu prošla 3. 12. 00:50–01:20Z na `0.1.35-rc.2` (#1768 issuecomment-7364473996). Pro `0.1.35-rc.3` ze stejného zdroje `e9c85278` se neopakovala. Čtením v 05:18Z se doložilo, že commit, revize pokynů `base-instructions-168`, tón, gbrain `0.60.733.0-lazurio.4` i běžící Chat jsou stejné.

Zkouška i čtení běžely na Bobovi se zkušebním Chatem `0.1.10-preview.20261202.2`, ne s pinem lany `0.1.10-lazurio.4`. Whether the test would pass the same with the stable Chat that people run is not established (the release owner's decision that this does not block 0.1.35, HumanAndMachine-ai/Machines#1768, 2026-12-03 05:25Z).

## The candidate

- Tag `v0.1.35-rc.3`, release run 47031644073 (success), prerelease published 2026-12-03T04:08:49Z.
- linux-x64: sha256 `466d11d9…`, 103 273 952 B. `lazurio.sigstore.json`: sha256 `5c10ad86…`, 11 745 B.
  - All three binaries were checked on the downloaded files against `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `.github/workflows/release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- **Qualification:** `qualify.yml` run 47033037429 succeeded with all 14 jobs at **04:16:14Z**, before any lane PR of rc.3 was planned.

## Scope and how each Machine got the candidate

Both lanes were planned only after the qualification passed, and each merge mark linked its green run.

- **The four Environments of the pilot Organization** on its tailnet host got it from LazurioExampleOrganization/infra#525: the Owner's and the member's Work Environments, the Team Environment and the Prostředí služeb.
  - Its CI Plan reconciles every guest (`reconcile-vm-105`, `-106`, `-107`, `-152` and the apps host).
    - The lane's `converge` list is whole again: it had been narrowed for an earlier test, and #525 restored it, taking over the lane's follow-up #523.
    - The Plan has 34 actions, `update` and `verify` only.
  - The PR was merged at 04:31:36Z after an independent review on the exact head.
  - Its push run (47035910261) applied it 04:32:11–05:04:13Z with `success`, `complete` and `conformant`, 135 of 135 checks passing.
- **One personal VM**, the Owner test account's Personal Environment, got it from its own lane (LazurioExampleOrganization/infra#524).
  - It was merged at 05:06:41Z after:
    - an independent review on the exact head;
    - the Environment owner's consent with the Plan digest;
    - a fresh Plan-only.
  - It was applied from the station 05:07:10–05:16:47Z, `success` and `conformant`. Only its two earlier checks of user acceptance stayed open. Its Launchpad unit started on the candidate at **05:13:30Z**, the last activation of a Machine in scope (below).
- **Not in this record:**
  - the release owner's own Personal Environment;
  - the member test account's Personal Environment, which stays on an earlier release (its reading fails, as in the records of 0.1.30 to 0.1.34).

## The stage

The stage starts at **05:13:30Z**, when the last Machine, `bce5a5489ecd7010`, started running the candidate (`docs/recovery-mode.md` G.3: the last Machine runs the candidate, proven by `update status` and a healthy Launchpad). One thread ran it, read-only except for the smoke tests and the real work on a Machine. It held both personas from 05:17:16Z. In parallel, from 05:18:21Z to 05:19:07Z, the transfer test's owner read the Owner's Personal Environment over the operator path, read-only, without a persona or a browser.

0. **From the activation to the first readings, 05:13:30–05:17:16Z.** The thread read this interval on the Machines afterwards, over the operator path and read-only (05:34–05:35Z):
   - **On `bce5a5489ecd7010`:**
     - the apply switched the Launchpad unit at 05:13:30Z: `Stopped`, then `Started`, onto the candidate's executable;
     - the unit is still that one start when read at 05:34:14Z: `ActiveEnterTimestamp` 05:13:30Z, the same invocation id, `NRestarts` 0, `active`/`running`;
     - its journal from 05:13:30Z to 05:26:00Z holds only that start and five start-up events, with no stop, failure or restart, and no update or rollback unit ran;
     - inside the apply, `lazurio update status --json` ran at 05:15:52Z, and the unit was read back at 05:15:53Z;
     - the apply's final readback, observed at 05:16:46Z, is `conformant`, with every installation check passing, the Launchpad's among them.
   - **On the four work Machines:**
     - they ran the candidate from #525, which ended at 05:04:13Z. For example, the Owner's Work Environment's Launchpad started on it at 04:55:01Z and next restarted only for the deliberate restart of step 2;
     - nothing else operated on Example in the interval: the station's apply lock was held by #524 until 05:16:52Z, and no rollout push run was in progress.
   - **What this proves:** R1 below found every Machine with `NRestarts` 0, `recover` healthy and the candidate active and served. Because every Launchpad ran unbroken from before or at 05:13:30Z, R1 covers the interval: Recovery mode needs a refused or failed start (R1, R4), a failed activation (R3) or invalid update state (R2). The first two would have shown in the journal or in `NRestarts`, the third in the apply, the fourth in R1's reading.
   - **What is not read directly:** `lazurio recover --json` itself first answered in R1, 3 min 46 s after the start. Before that, health rests on the unbroken unit and the apply's own readings above.
1. **R1, readings 05:17:16–05:18:24Z.** Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery` (the use case of `lazurio recover --json`) and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered;
   - the Launchpad unit's `NRestarts`.

   A step passes only when `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 05:18:25–05:18:35Z.** This is a Machine #525 updated. The work went over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.35-rc.3`, commit `e9c85278`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.34`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 05:18:25Z: `{"kind":"unchanged"}`, with the machine context digest `e81f7353…`;
   - a deliberate restart of the Launchpad unit at 05:18:26Z: `ActiveState=active`, `SubState=running`, `NRestarts` 0;
   - `lazurio recover --json` at 05:18:34Z: `healthy`, all five checks `ok`;
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit, and T3 Code stayed active.
3. **The smoke tests.** Each persona ran in a fresh headless profile of its own:
   - **`suite both`, 05:18:35–05:19:36Z:** 17 of 17 required steps passed. 8 optional steps passed and 1 was INCONCLUSIVE (a denied check whose network path failed), as before.
   - **The main path as the Owner and the member, 05:19:36–05:21:31Z:** 19 of 19 required steps passed.
     - Modules started and opened from their tiles (below, per Machine), and each Work Environment's chat answered.
     - Two optional steps failed: `marketplace` for each account. The station's script expects the registry of 2026-11-24, while the Marketplace answered HTTP 200 with 8 templates in newer versions, as in the records of 0.1.30 to 0.1.34.
   - **The tiles on every Environment each account lists, 05:21:31–05:23:08Z:** 12 of 12 required and 10 of 10 optional steps passed.
   - **The frame as the Owner test account, 05:23:08–05:24:08Z:** 12 of 12 required steps passed.
     - Its own Work and Personal Environments and Buddy's page showed no frame at any moment.
     - The Prostředí služeb showed a blue frame from 283 ms on, never a red one.
4. **R2, the end edge, readings 05:24:08–05:25:08Z.** These were the same readings. 12 of 12 required steps passed.
5. **Recovery issues:** none open with the label `recovery` (05:25Z).
6. **End:** `2026-12-03T05:25:08Z`, the green light.

### Per Machine

The opaque ids are those of the record. `recover` is `/api/recovery` (all five checks), `update` is `/api/update/status` (`running` / `active`), `/health` is the Launchpad's own version; `NRestarts` is the Launchpad unit's, read at each edge. The only restart in the stage was the deliberate one in step 2, and `NRestarts` counts failures, not deliberate restarts, so it stayed 0.

| Machine | Kind | R1 (05:17–05:18Z) | R2 (05:24–05:25Z) | Module starts observed |
| --- | --- | --- | --- | --- |
| `4cb47f16810a7edb` | work (the Owner's) | `recover` healthy, `update` 0.1.35-rc.3 / 0.1.35-rc.3, `/health` 0.1.35-rc.3, `NRestarts` 0 | the same | Knowledgebase (05:19:58Z) and Design system (05:20:05Z) started and opened from their tiles, HTTP 200; 13 tiles; the chat answered |
| `c04fe553256c9e52` | work (the member's) | the same as above | the same | Knowledgebase (05:20:58Z) started and opened from its tile, HTTP 200; 12 tiles; the chat answered |
| `7d3f2189170e39ea` | work (Prostředí služeb) | the same as above | the same | 1 tile listed; no module a test account works with is started there |
| `9289bc065828421b` | work (Team Environment) | the same as above | the same | 0 tiles: no module to start |
| `bce5a5489ecd7010` | personal (the Owner's) | the same as above | the same | 0 tiles on its Apps: no module to start; Buddy's page opened (frame step) |

## Browser acceptance of the changes

As the Owner test account on its Work Environment, after the rollout of rc.3 (05:25–05:27Z), 9 of 9 steps:
- #1383's state B: both causes named, "Open Buddy" in a new tab.
- #1383's state C: after signing in to Buddy and coming back, the window opens without a reload, at 1280 and 390 px.
- #1390's root `overscroll-behavior` (`y: none`, `x: auto`) and the Komunikace agentů icon.
- The Marketplace's "Šablony aplikací" card.

The same pass gave the same result on rc.2 at 00:26Z. A layout finding outside these changes is #1397.

## Earlier stages, replaced

Two stages ran over rc.2 with the same steps and the same results, at 01:25:49–01:33:41Z and at 03:28:13–03:36:10Z. Both followed a rollout that preceded rc.2's qualification, so neither is the recorded stage.
