# Ring 0 and the smoke test of v0.1.34-rc.2, 2026-12-01

`v0.1.34-rc.2` (`ba3de8de`) is the candidate for the final `v0.1.34`. It is `main` at `ba3de8de`, where `check.yml` passed on Linux and macOS (run 46560937188). `v0.1.34-rc.1` (`efb06a55`) was never released: its source check failed on a flaky test, fixed by #1356, and its tag has no release.

Against `v0.1.33` it carries:

- **#1341:** Buddy GEN4's Brain keeps each item in one place: open decisions on `buddy/priority`, with the Control Plane as their view.
- **#1348:** Buddy GEN4's Control Plane skill answers a message to people and an irreversible step in the form, each bound to its digest. It also names `"state": "done"` for a settled item.
- **#1349:** on a phone, Buddy GEN4 says the old Buddy's archive opens once his window is full screen. The sentence goes once people run a Chat with the fix in T3 Code.
- **Other changes:**
  - #1343 (the agent instructions read decisions through the register);
  - #1307 (stack profiles 2027.04);
  - test changes #1346, #1347, #1351 and #1356;
  - decision text #1350.

The canary stage ran on 2026-12-01 from 08:47:47Z (the finish of the last apply) to 09:04:02Z, including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green.

The record is [`qualification/canary/v0.1.34-rc.2.json`](../../qualification/canary/v0.1.34-rc.2.json), added by the same pull request as this file. Machines are opaque ids under the key of the earlier records, kept only at the station, so every Machine keeps the id it had there.

**This record is not a release.** `main` moved past the candidate before this record (#1357, #1358, #1310 and #1359 changed `docs/decisions.md` and `docs/decision-register.md`), so the final `v0.1.34` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `ba3de8de`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The Brain transfer test.** 0.1.34 changes Buddy's instructions (#1341, #1348, #1349), so the final waits for the transfer test. Its owner ran it on `0.1.34-rc.2` on the Owner test account's Personal Environment on 2026-12-01, about 08:32–08:55Z. It passed both ways, with the new criterion of #1341: a long open decision is one line with a valid `id`, a fresh agent finds it without its name, and after the answer it is gone and a fresh thread does not offer it (HumanAndMachine-ai/Machines#1704).

## The candidate

- Tag `v0.1.34-rc.2`, release run 46563495557 (success), prerelease published 2026-12-01T07:51:43Z.
- linux-x64: sha256 `10c2e3e3…`, 103 261 664 B. `lazurio.sigstore.json`: sha256 `31ba93c2…`, 11 745 B.
  - All three binaries were checked on the downloaded files against `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `.github/workflows/release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- Qualification `qualify.yml` run 46601877407: success, all 13 jobs. Its update journeys started from the final `v0.1.33`, published at 07:50:31Z before the candidate.

## Scope and how each Machine got the candidate

- **One personal VM**, the Owner test account's Personal Environment, got it first from its own lane (LazurioExampleOrganization/infra#489).
  - Merged at 08:06:00Z after:
    - an independent review on the exact head;
    - the Environment owner's consent with the Plan digest;
    - a fresh Plan-only.
  - Applied from the station 08:06:23–08:16:52Z, `success` and `conformant`. Only its two earlier `unknown` checks of user acceptance stayed open.
- **The four Environments of the pilot Organization** on its tailnet host got it from LazurioExampleOrganization/infra#490: the Owner's and the member's Work Environments, the Team Environment and the Prostředí služeb.
  - The pull request was merged after Bob's apply, following an independent review on the exact head. CI reported its Plan current on that head: 34 actions, the same as `main`'s.
  - Its push run (46605797307) applied it with `success`. The apply finished at **08:47:47Z** (`finished_at` of its evidence), and the GitHub job completed at 08:47:57Z. The apply's finish was the last time a Machine in scope got the candidate, and it is the start of the stage.
- **Not in this record:**
  - the release owner's own Personal Environment;
  - the member test account's Personal Environment, which stays on an earlier release (its reading fails, as in the records of 0.1.30 to 0.1.33).

## The stage

One thread ran the stage, read-only except for the smoke tests and the real work on a Machine. A unit at the station waited on the push run and then on the transfer test.

**Unlike earlier records, there was other work in scope between the start and R1.** The Brain transfer test ran on the Owner test account's Personal Environment from about 08:32Z to 08:55Z. It overlapped the push run, which did not touch that Environment. The test changed no software or configuration of the Machine. It talked with Buddy, switched his thread between Claude and Codex, and restored his settings. R1 followed its end at once, so the readings below include that Environment after the test.

The stage held both personas from 08:55:42Z.

1. **R1, the start edge, readings 08:55:57–08:56:44Z.** Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery` (the use case of `lazurio recover --json`) and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered;
   - the Launchpad unit's `NRestarts`.

   A step passes only when `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 08:56:53–08:57:02Z.** This is a Machine this lane updated. The work went over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.34-rc.2`, commit `ba3de8de`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.33`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 08:56:53Z: `{"kind":"unchanged"}`, with the machine context digest `285d7a81…`;
   - a restart of the Launchpad unit at 08:56:53Z: `ActiveState=active`, `SubState=running`, `NRestarts` 0;
   - `lazurio recover --json` at 08:57:01Z: `healthy`, all five checks `ok`;
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit, and T3 Code stayed active.
3. **The smoke tests.** Each persona ran in a fresh headless profile of its own:
   - **`suite both`, 08:57:02–08:58:09Z:** 17 of 17 required steps passed. 8 optional steps passed and 1 was INCONCLUSIVE, as before.
   - **The main path as the Owner and the member, 08:58:09–09:00:04Z:** 19 of 19 required steps passed.
     - Two optional steps failed: `marketplace` for each account. The station's script expects the registry of 2026-11-24, while the Marketplace answered HTTP 200 with 8 templates in newer versions, as in the records of 0.1.30 to 0.1.33.
     - The Marketplace's Mission Control detail answered.
   - **The tiles on every Environment each account lists, 09:00:04–09:01:42Z:** 12 of 12 required and 10 of 10 optional steps passed.
   - **The frame as the Owner test account, 09:01:42–09:02:50Z:** 12 of 12 required steps passed.
     - Its own Work and Personal Environments showed no frame at any moment.
     - The Prostředí služeb showed a blue frame from 501 ms on, never a red one.
4. **R2, the end edge, readings 09:03:06–09:03:54Z.** These were the same readings. 12 of 12 required steps passed.
5. **Recovery issues:** none open with the label `recovery` (09:04Z).
6. **End:** `2026-12-01T09:04:02Z`, the green light.

### Per Machine

At both edges (R1 and R2):
- `recover` answered `healthy` with all five checks `ok`;
- `update status` answered running and active `0.1.34-rc.2`;
- the Launchpad's own `GET /health` answered `0.1.34-rc.2` in normal mode;
- `NRestarts` was 0. On the Owner's Work Environment the count at R2 is the one after its deliberate restart in step 2.

T3 Code is not part of this candidate. Its version is recorded only so that a change can be told apart.

| Machine | Kind | R1 | R2 | `recover` | `active` / `/health` | `NRestarts` | T3 Code |
|---|---|---|---|---|---|---|---|
| `4cb47f16810a7edb` | work (Owner) | 08:56:03Z | 09:03:12Z | healthy at both edges | 0.1.34-rc.2 | 0 | 0.1.10-preview.20261121.1 |
| `7d3f2189170e39ea` | work (services) | 08:56:07Z | 09:03:17Z | healthy at both edges | 0.1.34-rc.2 | 0 | 0.1.2-lazurio.6 |
| `9289bc065828421b` | work (team) | 08:56:38Z | 09:03:49Z | healthy at both edges | 0.1.34-rc.2 | 0 | 0.1.2-lazurio.6 |
| `c04fe553256c9e52` | work (member) | 08:56:44Z | 09:03:54Z | healthy at both edges | 0.1.34-rc.2 | 0 | 0.1.9-lazurio.2 |
| `bce5a5489ecd7010` | personal (Owner) | 08:55:57Z | 09:03:06Z | healthy at both edges | 0.1.34-rc.2 | 0 | 0.1.10-preview.20261130.1 |

The Team Environment is listed as `work`, because the record's kinds are `work` and `personal`.

**Not in this record:** the member test account's Personal Environment was read at both edges: `healthy`, running and active `0.1.24`. No lane moves it to a candidate. Its readings are the failed optional steps of R1 and R2.

## Not verified

- Safari, Firefox and a real phone.
- The archive on a phone with the Chat people run (the stable T3 Code `v0.1.10-lazurio.6`): it follows on the Owner test account after this record. It is the condition for the first removal of the old Buddy for a person, not a condition of this release.
