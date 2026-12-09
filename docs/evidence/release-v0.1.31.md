# Ring 0 and the smoke test of v0.1.31-rc.3, 2026-11-28

`v0.1.31-rc.3` (`cc2dde1c`) is the candidate for the final `v0.1.31`. It is a hotfix of 0.1.30: the final 0.1.30 plus three fixes of search by meaning only, and nothing else. `main`'s newer content goes to 0.1.32.

- **#1299:** every window of a filling keeps what it computed, and a filling that gave up says `held` and is tried again on a later gbrain (#1298).
- **#1301:** the gbrain server gets the model's batch limit (`GBRAIN_AI_EMBED_TIMEOUT_MS` in `gbrain.service`); without it the server cancelled every request to a slow model after 60 s, so a batch was almost never saved.
- **#1302:** units every released Lazurio wrote stay Lazurio's and are rewritten to this release's. The canary of rc.2 found that rc.2 took the unit an earlier release wrote for `foreign`, left the brain alone and never gave the server the batch limit.

The branch `release/v0.1.31` is the tag `v0.1.30` plus the three cherry-picks; each has the same patch as its merged and reviewed commit on `main` (`88b934c8`, `1552b57b`, `2268d253`). Against `v0.1.30` only `src/brain/*`, the brain's tests and their fixture, and `docs/decisions.md` change. `src/folder` does not change: the revision of the instructions stays `base-instructions-158`.

The canary stage ran on 2026-11-28 from 23:24:04Z to 23:32:48Z, including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green.

The record is [`qualification/canary/v0.1.31-rc.3.json`](../../qualification/canary/v0.1.31-rc.3.json), added by the same pull request as this file. Machines are opaque ids under the key of the earlier records, kept only at the station, so every Machine keeps the id it had there.

**This record is not a release.** `main` has moved past `v0.1.30`, so after this record merges, the final `v0.1.31` is tagged on a release commit whose parent is this record's merge and whose tree is `cc2dde1c`'s outside `qualification/` and `docs/evidence/`, as for v0.1.20 to v0.1.27. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The Brain transfer test.** 0.1.31 changes neither Buddy's skill nor his instructions (`src/folder` is unchanged), so this record runs no transfer test, as the finals 0.1.29 and 0.1.30 did not either.

## The candidates

- **rc.1** (`c3124c86`, #1299): a trial on a real model and gbrain outside Lazurio saved batches but, through the running server, almost none: the server's 60 s limit. Not final.
- **rc.2** (`f8a97c1e`, + #1301): applied to the Owner test account's Personal Environment (LazurioExampleOrganization/infra#473). Read after it: the brain `foreign`, `gbrain.service` without the batch limit. Not final.
- **rc.3** (`cc2dde1c`, + #1302): this record.
  - Tag `v0.1.31-rc.3`, release run 46195750991 (success), prerelease published 2026-11-28T22:25:49Z.
  - linux-x64: sha256 `3c5a1683…`, 103 183 840 B. `lazurio.sigstore.json`: sha256 `8b3c3737…`, 11 565 B. All three binaries were checked on the downloaded files against `manifest.json`, and `gh attestation verify` with that bundle, bound to `.github/workflows/release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
  - Qualification `qualify.yml` run 46196620305 (artifact `qualification-v0.1.31-rc.3` for the candidate's published bytes): success.
  - `check.yml` on `cc2dde1c` (run 46192398812): green on attempt 2; attempt 1 failed on two timing flakes outside the brain (`buddy-first-meeting` on macOS and `frozen-install-process` on its time limit), and the failed jobs were run again.
  - **The trial of the fix with a real model** (gbrain `0.60.733.0-lazurio.4`, bge-m3 on one core, a server given the batch limit): with #1301 the filling reached zero in a setting close to the release owner's and in a stricter one; without it, it did not.

## Scope and how each Machine got the candidate

- **One personal VM**, the Owner test account's Personal Environment, got it from its own lane (LazurioExampleOrganization/infra#474).
  - The pull request was merged at 22:36:09Z after an independent review on the exact head and a fresh Plan-only.
  - It was applied 22:36:41–22:46:57Z from the station, `success` and `conformant`. Only its two earlier `unknown` checks stayed open.
  - **Read after it (22:47:29Z), the fix itself:** the brain `running` again (on rc.2 `foreign`); the setup's `units: rewritten` at 22:43:44Z with the server `running`; `GBRAIN_AI_EMBED_TIMEOUT_MS=600000` in the running `gbrain.service`; search by meaning `on`; no failed unit.
- **The four Environments of the pilot Organization** on its tailnet host got it from LazurioExampleOrganization/infra#470: the Owner's and the member's Work Environments, the Team Environment and the Prostředí služeb.
  - The pull request was merged at 22:51:09Z after an independent review on the exact head and a CI Plan current on it (34 actions, the same as `main`'s, Machines v0.12.276).
  - Its push run (46198706895) applied it, `success`, ending at **23:24:04Z**. That was the last time a Machine in scope got the candidate, and it is the start of the stage.
- **Not in this record:** the release owner's own Personal Environment, and the member test account's Personal Environment, which stays on an earlier release (its reading fails as in the record of 0.1.30).

## The stage

By one thread, read-only except the smoke tests and the real work on a Machine. A unit at the station waited on the push run and started the stage when it ended, with no other work on the pilot Organization in between. Both personas were held by this thread for the stage.

1. **R1, the start edge, readings 23:24:50–23:25:35Z,** 30 s after the last apply ended. Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery`, which is the use case of `lazurio recover --json`, and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered on its health socket at that moment;
   - the Launchpad unit's `NRestarts`.

   A step passes only when `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 23:25:43–23:25:53Z,** a Machine this lane updated, over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.31-rc.3`, commit `cc2dde1c`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.30`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 23:25:44Z: `{"kind":"unchanged"}`, with the machine context digest `9fed270d…`;
   - a restart of the Launchpad unit at 23:25:44Z: `ActiveState=active`, `SubState=running`, `ActiveEnterTimestamp` 23:25:44Z, `NRestarts` 0;
   - `lazurio recover --json` at 23:25:52Z: `healthy`, all five checks `ok` (`update-state-invalid`, `folder-state`, `self-check-failed`, `launchpad-unit`, `launchpad-health`);
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit; T3 Code stayed active.
3. **The smoke tests,** each persona in a fresh headless profile of its own:
   - **`suite both`, 23:25:53–23:27:04Z:** 17 of 17 required steps passed. 8 optional passed and 1 was INCONCLUSIVE, because the member's proxy does not reach the Owner test account's Personal Environment, as before.
   - **The main path as the Owner and the member, 23:27:04–23:28:57Z:** 19 of 19 required steps passed.
     - Knowledgebase and Design system were started from their tiles.
     - The chat answered on both Work Environments.
     - The Marketplace's Mission Control detail answered.
     - Two optional steps failed: `marketplace` for each account. The station's script for this step expects the registry of 2026-11-24. The Marketplace answered HTTP 200 with 8 templates in newer versions, as in the record of 0.1.30, so it is the script's expectation that is out of date, not the candidate.
   - **The tiles on every Environment each account lists, 23:28:57–23:30:37Z:** 12 of 12 required and 10 of 10 optional passed.
   - **The frame as the Owner test account, 23:30:37–23:31:39Z:** 12 of 12 required steps passed.
     - Its own Work and Personal Environments showed no frame at any moment, also while every read of the account was blocked.
     - Its own Buddy's page showed no frame.
     - The Prostředí služeb showed a blue frame from 295 ms on, never a red one.
4. **R2, the end edge, readings 23:31:54–23:32:37Z.** The same readings, `/health` and `NRestarts` included, 12 of 12 required steps passed.
5. **Recovery issues:** none open with the label `recovery` (23:32Z).
6. **End:** `2026-11-28T23:32:48Z`, the green light.

### Per Machine

At both edges, R1 (start) and R2 (end):
- `recover` answered `healthy` with all five checks `ok`;
- `update status` answered running and active `0.1.31-rc.3`;
- the Launchpad's own `GET /health` answered `0.1.31-rc.3` in normal mode;
- the Launchpad unit's `NRestarts` was 0 at both edges, so it did not grow during the stage. On the Owner's Work Environment the count at R2 is the one after its deliberate restart in step 2.

T3 Code is not part of this candidate; its version is recorded only so that a change can be told apart.

| Machine | Kind | R1 | R2 | `recover` R1 / R2 | `active` R1 / R2 | `/health` R1 / R2 | `NRestarts` R1 / R2 | Modules started and opened | T3 Code |
|---|---|---|---|---|---|---|---|---|---|
| `4cb47f16810a7edb` | work (Owner) | 23:24:55Z | 23:31:59Z | healthy / healthy | 0.1.31-rc.3 / 0.1.31-rc.3 | 0.1.31-rc.3 / 0.1.31-rc.3 | 0 / 0 | Knowledgebase and Design system, each started from its tile and opened on its own origin with HTTP 200; the chat answered | 0.1.10-preview.20261121.1 |
| `7d3f2189170e39ea` | work (services) | 23:25:00Z | 23:32:03Z | healthy / healthy | 0.1.31-rc.3 / 0.1.31-rc.3 | 0.1.31-rc.3 / 0.1.31-rc.3 | 0 / 0 | none to start: its one tile is the Organization's AI pool service, a service page and not a module | 0.1.2-lazurio.6 |
| `9289bc065828421b` | work (team) | 23:25:30Z | 23:32:32Z | healthy / healthy | 0.1.31-rc.3 / 0.1.31-rc.3 | 0.1.31-rc.3 / 0.1.31-rc.3 | 0 / 0 | none to start: Apps shows 0 module tiles | 0.1.2-lazurio.6 |
| `c04fe553256c9e52` | work (member) | 23:25:35Z | 23:32:37Z | healthy / healthy | 0.1.31-rc.3 / 0.1.31-rc.3 | 0.1.31-rc.3 / 0.1.31-rc.3 | 0 / 0 | Knowledgebase, started from its tile and opened on its own origin with HTTP 200; the chat answered | 0.1.9-lazurio.2 |
| `bce5a5489ecd7010` | personal (Owner) | 23:24:50Z | 23:31:54Z | healthy / healthy | 0.1.31-rc.3 / 0.1.31-rc.3 | 0.1.31-rc.3 / 0.1.31-rc.3 | 0 / 0 | none to start: Apps shows 0 module tiles | 0.1.10-preview.20261128.1 |

The Team Environment is listed as `work`, because the record's kinds are `work` and `personal`.

**Not in this record:** the member test account's Personal Environment was read at both edges (23:25:25Z and 23:32:27Z): `healthy`, running and active `0.1.24`, `/health` `0.1.24`, `NRestarts` 0. No lane moves it to a candidate, as for `v0.1.25` to `v0.1.30`; its two readings are the failed optional steps of R1 and R2.

## Not verified

- Safari, Firefox and a phone.
- The retry of a filling that gave up through Lazurio's own layer (`held` → filling → `on`): no Environment in scope has one, so it is taken on the release owner's Environment after the final (below).

## After the final

The release owner takes the retry of a filling that gave up (the test that a held filling resumes and reaches zero) on their own Personal Environment right after its update to the final, by reading only Lazurio's record: `attempt.result: "filling"`, `meaningWindow` with a falling `remaining`, then `status.meaning: "on"`. No other Environment has a filling that gave up, and preparing one by hand on a test Environment is a host change outside its deployment engine.
