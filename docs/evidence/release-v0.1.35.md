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

The recorded canary stage ran on 2026-12-03 from 03:28:13Z to 03:36:10Z, after the candidate's qualification passed (01:40Z), including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green. An earlier stage (01:25:49–01:33:41Z) ran before the qualification passed; on review it was replaced by this one, and it is described at the end only for completeness.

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
  - Applied from the station 00:38:13–**00:48:50Z**, `success` and `conformant`. Only its two earlier checks of user acceptance stayed open. This apply's finish was the last time a Machine in scope got the candidate.
- **After that**, the pilot Organization's tailnet host took Machines v0.12.287 (LazurioExampleOrganization/infra#518, 00:50:32–01:23:48Z, `success`, 134 of 134). That apply converges the same four guests; it did not change their Platform, and R1 read them after it.
- **Not in this record:**
  - the release owner's own Personal Environment;
  - the member test account's Personal Environment, which stays on an earlier release (its reading fails, as in the records of 0.1.30 to 0.1.34).

**Order against the qualification.** The candidate was rolled to these Machines before its qualification passed: the first attempt of `qualify.yml` (22:22Z) lost one macOS journey to the hosted queue, and the rerun passed at 01:40Z, after both applies. The Machines were not rolled again: they already ran the exact qualified bytes (the same tag, manifest and digests). The recorded stage starts after the qualification passed, at 03:28:13Z, with every in-scope Machine read on the candidate and healthy (R1). The release owner decided this order on review (HumanAndMachine-ai/Machines#1768, 2026-12-03 03:26Z): no exception from the gate, a new stage over the qualified candidate.

## The stage

One thread ran the stage, read-only except for the smoke tests and the real work on a Machine. It held both personas from 03:28:13Z; no other work ran on the in-scope Machines during it.

1. **R1, the start edge, readings 03:28:13–03:29:21Z.** Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery` (the use case of `lazurio recover --json`) and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered;
   - the Launchpad unit's `NRestarts`.

   A step passes only when `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 03:29:22–03:29:32Z.** This is a Machine #511 updated. The work went over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.35-rc.2`, commit `e9c85278`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.34`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 03:29:23Z: `{"kind":"unchanged"}`, with the machine context digest `0e228421…`;
   - a deliberate restart of the Launchpad unit at 03:29:23Z: `ActiveState=active`, `SubState=running`, `NRestarts` 0;
   - `lazurio recover --json` at 03:29:31Z: `healthy`, all five checks `ok`;
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit, and T3 Code stayed active.
3. **The smoke tests.** Each persona ran in a fresh headless profile of its own:
   - **`suite both`, 03:29:32–03:30:34Z:** 17 of 17 required steps passed. 8 optional steps passed and 1 was INCONCLUSIVE (a denied check whose network path failed), as before.
   - **The main path as the Owner and the member, 03:30:34–03:32:27Z:** 19 of 19 required steps passed.
     - Modules started and opened from their tiles (below, per Machine), and each Work Environment's chat answered.
     - Two optional steps failed: `marketplace` for each account. The station's script expects the registry of 2026-11-24, while the Marketplace answered HTTP 200 with 8 templates in newer versions, as in the records of 0.1.30 to 0.1.34.
   - **The tiles on every Environment each account lists, 03:32:27–03:34:07Z:** 12 of 12 required and 10 of 10 optional steps passed.
   - **The frame as the Owner test account, 03:34:07–03:35:10Z:** 12 of 12 required steps passed.
     - Its own Work and Personal Environments and Buddy's page showed no frame at any moment.
     - The Prostředí služeb showed a blue frame from 309 ms on, never a red one.
4. **R2, the end edge, readings 03:35:10–03:36:09Z.** These were the same readings. 12 of 12 required steps passed.
5. **Recovery issues:** none open with the label `recovery` (03:36Z).
6. **End:** `2026-12-03T03:36:10Z`, the green light.

### Per Machine

The opaque ids are those of the record. `recover` is `/api/recovery` (all five checks), `update` is `/api/update/status` (`running` / `active`), `/health` is the Launchpad's own version; `NRestarts` is the Launchpad unit's, read at each edge. The only restart in the stage was the deliberate one in step 2, and `NRestarts` counts failures, not deliberate restarts, so it stayed 0.

| Machine | Kind | R1 (03:28–03:29Z) | R2 (03:35–03:36Z) | Module starts observed |
| --- | --- | --- | --- | --- |
| `4cb47f16810a7edb` | work (the Owner's) | `recover` healthy, `update` 0.1.35-rc.2 / 0.1.35-rc.2, `/health` 0.1.35-rc.2, `NRestarts` 0 | the same | Knowledgebase (03:30:55Z) and Design system (03:31:03Z) started and opened from their tiles, HTTP 200; 13 tiles; the chat answered |
| `c04fe553256c9e52` | work (the member's) | the same as above | the same | Knowledgebase (03:31:56Z) started and opened from its tile, HTTP 200; 12 tiles; the chat answered |
| `7d3f2189170e39ea` | work (Prostředí služeb) | the same as above | the same | 1 tile listed; no module a test account works with is started there |
| `9289bc065828421b` | work (Team Environment) | the same as above | the same | 0 tiles: no module to start |
| `bce5a5489ecd7010` | personal (the Owner's) | the same as above | the same | 0 tiles on its Apps: no module to start; Buddy's page opened (frame step) |

## The earlier stage, replaced

A first stage ran from 01:25:49Z to 01:33:41Z with the same steps and the same results (R1 and R2 12 of 12, `suite` 17 of 17, the main path 19 of 19, the tiles and the frame 12 of 12, the real work `unchanged` and `healthy`). It started before the qualification passed and overlapped the end of the transfer test's thread on the Owner's Personal Environment, so it is not the recorded stage.

**Browser acceptance of the changes**, as the Owner test account on its Work Environment after #511's END (00:26Z), 9 of 9 steps: #1383's state B (both causes named, "Open Buddy" in a new tab) and state C (after signing in to Buddy and coming back, the window opens without a reload) at 1280 and 390 px; #1390's root `overscroll-behavior` (`y: none`, `x: auto`) and the Komunikace agentů icon; the Marketplace's "Šablony aplikací" card. A layout finding outside these changes is #1397.
