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

Run from the station right after the push run's end, as for 0.1.30:

| Step | Result | The same as 0.1.30's record |
|---|---|---|
| R1 readings | every Machine in scope `running and active 0.1.31-rc.3`, recovery `healthy`; optional failure: the member's Personal Environment (0.1.24, out of scope) | yes |
| Real work on a Machine (G.3) | rc 0; `doctor` `broken` before and after on the same tool and module warnings; 0 failed units | yes |
| Account suite, both accounts | PASS, 17/17 required | yes |
| Main flows, both accounts | 19/19 required; optional `marketplace` failed for both accounts | yes |
| Tiles | PASS, 12/12 required | yes |
| Frame of the place | PASS, 12/12 required | yes |
| R2 readings | as R1 | yes |

Open recovery issues at the end: 0.

## After the final

The release owner takes the retry of a filling that gave up (the test that a held filling resumes and reaches zero) on their own Personal Environment right after its update to the final, by reading only Lazurio's record: `attempt.result: "filling"`, `meaningWindow` with a falling `remaining`, then `status.meaning: "on"`. No other Environment has a filling that gave up, and preparing one by hand on a test Environment is a host change outside its deployment engine.
