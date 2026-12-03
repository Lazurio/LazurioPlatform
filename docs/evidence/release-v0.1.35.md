# Ring 0 and the smoke test of v0.1.35-rc.2, 2026-12-03

`v0.1.35-rc.2` (`e9c85278`) is the candidate for the final `v0.1.35`. It is `main` at `e9c85278`, where every check of `check.yml` passed on Linux and macOS and completed on GitHub before the tag (2026-12-02 21:53:16Z). `v0.1.35-rc.1` (`fa0a980e`) was released and ran on the Owner test account's Personal Environment only (LazurioExampleOrganization/infra#509); the final is cut from rc.2, which `main` had moved to.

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

The canary stage ran on 2026-12-03 from 00:48:50Z (the finish of the last apply) to 01:33:41Z, including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green.

The record is [`qualification/canary/v0.1.35-rc.2.json`](../../qualification/canary/v0.1.35-rc.2.json), added by the same pull request as this file. Machines are opaque ids under the key of the earlier records, kept only at the station, so every Machine keeps the id it had there.

**This record is not a release.** `main` moved past the candidate before this record (among others #1372, #1387, #1396), so the final `v0.1.35` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `e9c85278`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The Brain transfer test.** 0.1.35 changes the rendered Folder (#1383, #1389), so the final waits for the transfer test. Its owner ran it on `0.1.35-rc.2` on the Owner test account's Personal Environment on 2026-12-03, about 00:50–01:20Z. It passed both ways (HumanAndMachine-ai/Machines#1768).

## The candidate

- Tag `v0.1.35-rc.2`, release run 46979223610 (success, attempt 2), prerelease published 2026-12-02T22:22:25Z.
  - The first attempt's `Build darwin-arm64` was cancelled by the hosted macOS queue before any step ran.
- linux-x64: sha256 `303689aa…`, 103 273 952 B. `lazurio.sigstore.json`: sha256 `0490bd1d…`, 11 600 B.
  - All three binaries were checked on the downloaded files against `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `.github/workflows/release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- Qualification `qualify.yml` run 46984315037: success, all 13 jobs (attempt 2, completed 01:40Z). In its first attempt `J3 on macos-15` was cancelled by the hosted macOS queue before any step ran, so the evidence job failed; the cancelled jobs ran again. Its update journeys started from the final `v0.1.34`.

## Scope and how each Machine got the candidate

- **The four Environments of the pilot Organization** on its tailnet host got it from LazurioExampleOrganization/infra#511: the Owner's and the member's Work Environments, the Team Environment and the Prostředí služeb.
  - The pull request first planned rc.1. It moved to rc.2 before any apply, after #510 and #513 on the same lane, each with a fresh CI Plan, and was merged after an independent review on the exact head.
  - Its push run (46998076057) applied it with `success`, `complete` and `conformant`, 134 of 134 checks passing. The apply ran 23:50:07Z–00:20:12Z.
- **One personal VM**, the Owner test account's Personal Environment, got it from its own lane (LazurioExampleOrganization/infra#515).
  - Merged at 00:37:46Z after:
    - an independent review on the exact head;
    - the Environment owner's consent with the Plan digest;
    - a fresh Plan-only. The Plan was computed again because the Environment's Chat had moved to a preview at 23:14Z.
  - Applied from the station 00:38:13–**00:48:50Z**, `success` and `conformant`. Only its two earlier checks of user acceptance stayed open. This apply's finish was the last time a Machine in scope got the candidate, and it is the start of the stage.
- **After the start**, the pilot Organization's tailnet host took Machines v0.12.287 (LazurioExampleOrganization/infra#518, 00:50:32–01:23:48Z, `success`, 134 of 134). That apply converges the same four guests; it did not change their Platform, and R1 read them after it.
- **Not in this record:**
  - the release owner's own Personal Environment;
  - the member test account's Personal Environment, which stays on an earlier release (its reading fails, as in the records of 0.1.30 to 0.1.34).

## The stage

One thread ran the stage, read-only except for the smoke tests and the real work on a Machine. It started by hand after #518's apply.

**Other work in scope between the start and R1.** The Brain transfer test ran on the Owner test account's Personal Environment from about 00:50Z to 01:20Z, and its thread restored Buddy's settings until about 01:33Z. It changed no software or configuration of the Machine. The stage started at 01:25:49Z, while that thread was still restoring, because the stage thread missed its occupancy line; the readings and the smoke tests ran in their own browser profiles and wrote nothing to Buddy's thread.

1. **R1, the start edge, readings 01:25:49–01:26:52Z.** Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery` (the use case of `lazurio recover --json`) and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered;
   - the Launchpad unit's `NRestarts`.

   A step passes only when `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 01:26:52–01:27:02Z.** This is a Machine #511 updated. The work went over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.35-rc.2`, commit `e9c85278`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.34`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 01:26:53Z: `{"kind":"unchanged"}`, with the machine context digest `3fa972ef…`;
   - a restart of the Launchpad unit at 01:26:53Z: `ActiveState=active`, `SubState=running`, `NRestarts` 0;
   - `lazurio recover --json` at 01:27:01Z: `healthy`, all five checks `ok`;
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit, and T3 Code stayed active.
3. **The smoke tests.** Each persona ran in a fresh headless profile of its own:
   - **`suite both`, 01:27:02–01:28:04Z:** 17 of 17 required steps passed. 8 optional steps passed and 1 was INCONCLUSIVE (a denied check whose network path failed), as before.
   - **The main path as the Owner and the member, 01:28:04–01:29:59Z:** 19 of 19 required steps passed.
     - Two optional steps failed: `marketplace` for each account. The station's script expects the registry of 2026-11-24, while the Marketplace answered HTTP 200 with 8 templates in newer versions, as in the records of 0.1.30 to 0.1.34.
     - The Marketplace's Mission Control detail answered.
   - **The tiles on every Environment each account lists, 01:29:59–01:31:38Z:** 12 of 12 required and 10 of 10 optional steps passed.
   - **The frame as the Owner test account, 01:31:38–01:32:39Z:** 12 of 12 required steps passed.
     - Its own Work and Personal Environments and Buddy's page showed no frame at any moment.
     - The Prostředí služeb showed a blue frame from 342 ms on, never a red one.
4. **R2, the end edge, readings 01:32:39–01:33:40Z.** These were the same readings. 12 of 12 required steps passed.
5. **Recovery issues:** none open with the label `recovery` (01:33Z).
6. **End:** `2026-12-03T01:33:41Z`, the green light.

**Browser acceptance of the changes**, as the Owner test account on its Work Environment after #511's END (00:26Z), 9 of 9 steps: #1383's state B (both causes named, "Open Buddy" in a new tab) and state C (after signing in to Buddy and coming back, the window opens without a reload) at 1280 and 390 px; #1390's root `overscroll-behavior` (`y: none`, `x: auto`) and the Komunikace agentů icon; the Marketplace's "Šablony aplikací" card. A layout finding outside these changes is #1397.
