# Ring 0 and the smoke test of v0.1.32-rc.1, 2026-11-30

`v0.1.32-rc.1` (`d0a2ccc5`) is the candidate for the final `v0.1.32`. It is `main` at `d0a2ccc5`, not a branch. Among others it carries:

- **#1312:** Buddy GEN4 knows that the old Buddy's archive exists and how to search it.
- **#1311:** "Dokončím později" on Buddy's step.
- **#1313:** the Folder skill `oponentura`.
- **#1317:** `lazurio buddy gen3 remove`. No apply in this record runs it.
- **#1309:** the Brain named Brain.

The instructions move from `base-instructions-158` to `base-instructions-164`.

The canary stage ran on 2026-11-30 from 02:34:14Z to 02:47:18Z, including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green.

The record is [`qualification/canary/v0.1.32-rc.1.json`](../../qualification/canary/v0.1.32-rc.1.json), added by the same pull request as this file. Machines are opaque ids under the key of the earlier records, kept only at the station, so every Machine keeps the id it had there.

**This record is not a release.** The final `v0.1.32` is tagged after this record merges. It is tagged on a release commit whose parent is this record's merge and whose tree is `d0a2ccc5`'s outside `qualification/` and `docs/evidence/`. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The Brain transfer test.** 0.1.32 changes Buddy's skill and instructions (`src/folder`, `base-instructions-164`), so the final also waits for the transfer test. The release owner runs it separately, not before 2026-11-30 19:00Z. This record does not run it.

## The candidate

- Tag `v0.1.32-rc.1`, release run 46329121041 (success), prerelease published 2026-11-30T00:40:15Z.
- linux-x64: sha256 `2e61b874…`, 103 253 472 B. `lazurio.sigstore.json`: sha256 `817d169e…`, 11 976 B.
  - All three binaries were checked on the downloaded files against `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `.github/workflows/release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- Qualification `qualify.yml` run 46330294535 (artifact `qualification-v0.1.32-rc.1` for the candidate's published bytes): success, J1–J6 on linux-x64 and darwin-arm64.
- `check.yml` on `d0a2ccc5` (run 46325255137): green on attempt 2. Attempt 1 failed on the known flakes of #1058, which stays open (the failures are noted there):
  - in `tests/computers-broker.test.ts` on Linux, "an update the application starts (answer / drop)";
  - in `tests/computers-attach.test.ts` on macOS, "a computer the gateway proved is ready at once…", a time-out.

## Scope and how each Machine got the candidate

- **One personal VM**, the Owner test account's Personal Environment, got it from its own lane (LazurioExampleOrganization/infra#479).
  - The pull request was merged at 01:29:40Z. Before that it had an independent review on the exact head, the Environment owner's consent with the Plan digest, and a fresh Plan-only.
  - It was applied from the station, `success` and `conformant`, ending at 01:45:09Z. Only its two earlier `unknown` checks of user acceptance stayed open.
  - A first attempt at 01:31Z stopped before any change: the station's copy of the new artifact was missing (Machines#1037).
  - **Read after it (01:46–01:47Z), the archive itself (#1312):** Buddy GEN4 was asked without a path when the Owner test account last wrote with the old Buddy. It answered in 14 s with the topic, the time, the channel and the record's ID from the archive. Asked about something the archive does not hold, it said it found nothing.
- **The four Environments of the pilot Organization** on its tailnet host got it from LazurioExampleOrganization/infra#480: the Owner's and the member's Work Environments, the Team Environment and the Prostředí služeb.
  - The pull request was merged at 02:04:42Z after an independent review on the exact head. CI reported its Plan current on that head (34 actions, the same as `main`'s, Machines v0.12.280).
  - Its push run (46338627478) applied it: `success`, `conformant`, `healthy`, no failed check. It ended at **02:34:14Z**. That was the last time a Machine in scope got the candidate, and it is the start of the stage.
- **Not in this record:**
  - the release owner's own Personal Environment;
  - the member test account's Personal Environment, which stays on an earlier release (its reading fails as in the records of 0.1.30 and 0.1.31).

## The stage

One thread ran the stage. It was read-only except for the smoke tests and the real work on a Machine. A unit at the station waited on the push run and started the stage when it ended, with no other work on the pilot Organization in between. This thread held both personas for the stage.

1. **R1, the start edge, readings 02:34:58–02:35:39Z.** Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery`, which is the use case of `lazurio recover --json`, and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered on its health socket at that moment;
   - the Launchpad unit's `NRestarts`.

   A step passes only when three things hold: `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 02:35:49–02:35:59Z.** This is a Machine this lane updated; the work went over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.32-rc.1`, commit `d0a2ccc5`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.31`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 02:35:50Z: `{"kind":"unchanged"}`, with the machine context digest `33348ffb…`;
   - a restart of the Launchpad unit at 02:35:50Z: `ActiveState=active`, `SubState=running`, `ActiveEnterTimestamp` 02:35:50Z, `NRestarts` 0;
   - `lazurio recover --json` at 02:35:58Z: `healthy`, all five checks `ok` (`update-state-invalid`, `folder-state`, `self-check-failed`, `launchpad-unit`, `launchpad-health`);
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit; T3 Code stayed active.
3. **The smoke tests.** Each persona ran in a fresh headless profile of its own:
   - **`suite both`, 02:35:59–02:37:02Z:** 17 of 17 required steps passed. 8 optional steps passed and 1 was INCONCLUSIVE, because the member's proxy does not reach the Owner test account's Personal Environment, as before.
   - **The main path as the Owner and the member, 02:37:02–02:38:57Z:** 19 of 19 required steps passed.
     - Knowledgebase and Design system were started from their tiles.
     - The chat answered on both Work Environments.
     - The Marketplace's Mission Control detail answered.
     - Two optional steps failed: `marketplace` for each account. The station's script for this step expects the registry of 2026-11-24. The Marketplace answered HTTP 200 with 8 templates in newer versions, as in the records of 0.1.30 and 0.1.31, so the script's expectation is out of date, not the candidate.
   - **The tiles on every Environment each account lists:**
     - First run, 02:38:57–02:40:10Z: the member's part passed. On the Owner's part GitHub gave no answer to the password, so the sign-in was INCONCLUSIVE and the part stopped early. Nothing of the candidate was reached.
     - The station's script advises one repeat after a pause. The repeat ran 02:44:33–02:46:10Z, and 12 of 12 required and 10 of 10 optional steps passed.
     - Because the repeat ran after R2, a second end edge (R2b) follows it.
   - **The frame as the Owner test account, 02:40:10–02:41:14Z:** 12 of 12 required steps passed.
     - Its own Work and Personal Environments showed no frame at any moment, also while every read of the account was blocked.
     - Its own Buddy's page showed no frame.
     - The Prostředí služeb showed a blue frame from 681 ms on, never a red one.
4. **R2, the end edge, readings 02:41:25–02:42:04Z.** These were the same readings, `/health` and `NRestarts` included. 12 of 12 required steps passed.
5. **R2b, the end edge after the repeated tiles, readings 02:46:29–02:47:07Z.** These were the same readings again. 12 of 12 required steps passed.
6. **Recovery issues:** none open with the label `recovery` (02:47Z).
7. **End:** `2026-11-30T02:47:18Z`, the green light.

### Per Machine

At every edge (R1 at the start, R2 and R2b at the end):
- `recover` answered `healthy` with all five checks `ok`;
- `update status` answered running and active `0.1.32-rc.1`;
- the Launchpad's own `GET /health` answered `0.1.32-rc.1` in normal mode;
- the Launchpad unit's `NRestarts` was 0 at every edge, so it did not grow during the stage. On the Owner's Work Environment the count after R1 is the one after its deliberate restart in step 2.

T3 Code is not part of this candidate. Its version is recorded only so that a change can be told apart.

| Machine | Kind | R1 | R2 / R2b | `recover` | `active` | `/health` | `NRestarts` | Modules started and opened | T3 Code |
|---|---|---|---|---|---|---|---|---|---|
| `4cb47f16810a7edb` | work (Owner) | 02:35:02Z | 02:41:30Z / 02:46:33Z | healthy at every edge | 0.1.32-rc.1 | 0.1.32-rc.1 | 0 | Knowledgebase and Design system, each started from its tile and opened on its own origin with HTTP 200; the chat answered | 0.1.10-preview.20261121.1 |
| `7d3f2189170e39ea` | work (services) | 02:35:07Z | 02:41:34Z / 02:46:37Z | healthy at every edge | 0.1.32-rc.1 | 0.1.32-rc.1 | 0 | none to start: its one tile is the Organization's AI pool service, a service page and not a module | 0.1.2-lazurio.6 |
| `9289bc065828421b` | work (team) | 02:35:34Z | 02:41:59Z / 02:47:02Z | healthy at every edge | 0.1.32-rc.1 | 0.1.32-rc.1 | 0 | none to start: Apps shows 0 module tiles | 0.1.2-lazurio.6 |
| `c04fe553256c9e52` | work (member) | 02:35:39Z | 02:42:04Z / 02:47:07Z | healthy at every edge | 0.1.32-rc.1 | 0.1.32-rc.1 | 0 | Knowledgebase, started from its tile and opened on its own origin with HTTP 200; the chat answered | 0.1.9-lazurio.2 |
| `bce5a5489ecd7010` | personal (Owner) | 02:34:59Z | 02:41:26Z / 02:46:29Z | healthy at every edge | 0.1.32-rc.1 | 0.1.32-rc.1 | 0 | none to start: Apps shows 0 module tiles; the archive answer above | 0.1.10-preview.20261129.6 |

The Team Environment is listed as `work`, because the record's kinds are `work` and `personal`.

**Not in this record:** the member test account's Personal Environment was read at every edge: `healthy`, running and active `0.1.24`, `/health` `0.1.24`, `NRestarts` 0. No lane moves it to a candidate, as for `v0.1.25` to `v0.1.31`. Its readings are the failed optional steps of R1, R2 and R2b.

## Not verified

- Safari, Firefox and a phone.
- That the archive answer names the very last record. The answer carries a concrete time, channel and the ID in the archive's own form. The station has no path to read the Personal Environment's files without an operator change.
- The Brain transfer test (above). It runs separately before the final.
