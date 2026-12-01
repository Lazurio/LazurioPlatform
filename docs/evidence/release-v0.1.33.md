# Ring 0 and the smoke test of v0.1.33-rc.1, 2026-11-30

`v0.1.33-rc.1` (`5966be59`) is the candidate for the final `v0.1.33`. It is `main` at `5966be59`, where `check.yml` passed at the first attempt on Linux and macOS (run 46497688102). Against `v0.1.32-rc.1` it carries:

- **#1331:** Buddy GEN4's introduction never opens by itself. His address on the phone beat is a link to his recorded origin.
- **#1336:** Buddy GEN4 says where the old Buddy's archive is so a person finds it (#1334).
- **#1335:** `lazurio buddy gen3 remove` resets the failed state of the units it removed.
- **Test budgets:** #1332 (#879) and #1340 (#1229).
- **Documentation:** the decision register and documentation changes #1316, #1328 and #1330, and the canary record of 0.1.32 (#1329).

The canary stage ran on 2026-11-30 from 22:02:41Z to 22:11:09Z, including the real work on a Machine (`docs/recovery-mode.md` G.3). It is green.

The record is [`qualification/canary/v0.1.33-rc.1.json`](../../qualification/canary/v0.1.33-rc.1.json), added by the same pull request as this file. Machines are opaque ids under the key of the earlier records, kept only at the station, so every Machine keeps the id it had there.

**This record is not a release.** After this record merges, the final `v0.1.33` is tagged on a release commit. Its parent is this record's merge, and its tree is `5966be59`'s outside `qualification/` and `docs/evidence/`. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**The Brain transfer test.** 0.1.33 changes Buddy's instructions (#1336), so the final waits for the transfer test. Its owner ran it on `0.1.33-rc.1` on the Owner test account's Personal Environment on 2026-11-30 at about 21:15Z. It passed both ways, 5 of 5 (HumanAndMachine-ai/Machines#1655).

## The candidate

- Tag `v0.1.33-rc.1`, release run 46502579040 (success), prerelease published 2026-11-30T20:19:32Z.
- linux-x64: sha256 `cccc83f5…`, 103 249 376 B. `lazurio.sigstore.json`: sha256 `105b021a…`, 11 659 B.
  - All three binaries were checked on the downloaded files against `manifest.json`.
  - `gh attestation verify` with that bundle, bound to `.github/workflows/release.yml` at the tag, accepts the manifest, each binary, `install.sh` and the shell archive.
- Qualification `qualify.yml` run 46504889730 (artifact `qualification-v0.1.33-rc.1` for the candidate's published bytes): success.

## Scope and how each Machine got the candidate

- **One personal VM**, the Owner test account's Personal Environment, got it first from its own lane (LazurioExampleOrganization/infra#487).
  - Merged at 20:39:44Z after:
    - an independent review on the exact head;
    - the Environment owner's consent with the Plan digest;
    - a fresh Plan-only.
  - Applied from the station 20:40:31–20:49:52Z, `success` and `conformant`. Only its two earlier `unknown` checks of user acceptance stayed open.
  - **Read after it, at 390 px (#1331):**
    - The introduction did not open by itself, neither at the first visit nor after a reload.
    - His figure opened his window in 220 ms.
    - Nastavení → Buddy → "Přehrát představení" played the introduction, and its phone beat links his origin in a new tab.
  - **Začínáme.** For a person who has met Buddy, the done step offers "Upravit", which leads to Nastavení → Buddy. The introduction is therefore one tap further from Začínáme. A person who has not met him meets him in Začínáme's step.
  - **Asked where the old Buddy's archive is (#1336),** Buddy GEN4 on Codex answered:
    - the archive is in the home folder under the folder `Buddy/archiv`, which the chat draws as a folder chip;
    - Files does not show it, because Files shows only Documents;
    - he can search it, or with consent copy a part into Documents.

    A tap on the chip opens T3 Code's file panel with the archive listed, at 1280 px and at 390 px in full screen. In the small panel at 390 px it shows nothing visible.
- **The four Environments of the pilot Organization** on its tailnet host got it from LazurioExampleOrganization/infra#488: the Owner's and the member's Work Environments, the Team Environment and the Prostředí služeb.
  - The pull request was merged at 21:32:33Z after an independent review on the exact head. CI reported its Plan current on that head: 34 actions, the same as `main`'s, Machines v0.12.281.
  - Its push run (46517829144) applied it: `success`, `conformant`, `healthy`, no failed check. It ended at **22:02:41Z**. That was the last time a Machine in scope got the candidate, and it is the start of the stage.
- **Not in this record:**
  - the release owner's own Personal Environment;
  - the member test account's Personal Environment, which stays on an earlier release (its reading fails, as in the records of 0.1.30 to 0.1.32).

## The stage

One thread ran the stage. It was read-only except for the smoke tests and the real work on a Machine. A unit at the station waited on the push run and started the stage when it ended, with no other work on the pilot Organization in between. This thread held both personas for the stage.

1. **R1, the start edge, readings 22:03:26–22:04:06Z.** Every Machine was read through its own Launchpad, as the test accounts:
   - `/api/recovery`, which is the use case of `lazurio recover --json`, and `/api/update/status`;
   - the `launchpad-health` check of `/api/recovery`, which carries the `version` that the Launchpad's own `GET /health` answered;
   - the Launchpad unit's `NRestarts`.

   A step passes only when `recover` is healthy, `running` and `active` are the candidate, and that `/health` version is the candidate. No Launchpad was in recovery mode. 12 of 12 required steps passed.
2. **Real work on the Owner's Work Environment, 22:04:18–22:04:28Z.** This is a Machine this lane updated; the work went over its operator SSH entry (`docs/recovery-mode.md` G.3):
   - `lazurio --version`: `0.1.33-rc.1`, commit `5966be59`;
   - `lazurio doctor`: verdict `broken`, because one required tool is missing on this test account (`tool`: `fail`), as for `0.1.24` to `0.1.32`. The other findings are `warn`;
   - `lazurio machine folder-refresh` at 22:04:19Z: `{"kind":"unchanged"}`, with the machine context digest `b86a32b0…`;
   - a restart of the Launchpad unit at 22:04:19Z: `ActiveState=active`, `SubState=running`, `NRestarts` 0;
   - `lazurio recover --json` at 22:04:27Z: `healthy`, all five checks `ok`;
   - `lazurio doctor` after it: `broken` on the same findings;
   - no failed unit; T3 Code stayed active.
3. **The smoke tests.** Each persona ran in a fresh headless profile of its own:
   - **`suite both`, 22:04:28–22:05:32Z:** 17 of 17 required steps passed. 8 optional steps passed and 1 was INCONCLUSIVE, because the member's proxy does not reach the Owner test account's Personal Environment, as before.
   - **The main path as the Owner and the member, 22:05:32–22:07:25Z:** 19 of 19 required steps passed.
     - Knowledgebase and Design system were started from their tiles.
     - The chat answered on both Work Environments.
     - The Marketplace's Mission Control detail answered.
     - Two optional steps failed: `marketplace` for each account. The station's script expects the registry of 2026-11-24, while the Marketplace answered HTTP 200 with 8 templates in newer versions, as in the records of 0.1.30 to 0.1.32.
   - **The tiles on every Environment each account lists, 22:07:25–22:09:07Z:** 12 of 12 required and 10 of 10 optional steps passed.
   - **The frame as the Owner test account, 22:09:07–22:10:08Z:** 12 of 12 required steps passed.
     - Its own Environments and its own Buddy's page showed no frame at any moment.
     - The Prostředí služeb showed a blue frame from 294 ms on, never a red one.
4. **R2, the end edge, readings 22:10:19–22:10:57Z.** These were the same readings. 12 of 12 required steps passed.
5. **Recovery issues:** none open with the label `recovery` (22:11Z).
6. **End:** `2026-11-30T22:11:09Z`, the green light.

### Per Machine

At both edges (R1 and R2):
- `recover` answered `healthy` with all five checks `ok`;
- `update status` answered running and active `0.1.33-rc.1`;
- the Launchpad's own `GET /health` answered `0.1.33-rc.1` in normal mode;
- `NRestarts` was 0. On the Owner's Work Environment the count at R2 is the one after its deliberate restart in step 2.

T3 Code is not part of this candidate. Its version is recorded only so that a change can be told apart.

| Machine | Kind | R1 | R2 | `recover` | `active` / `/health` | `NRestarts` | Modules started and opened | T3 Code |
|---|---|---|---|---|---|---|---|---|
| `4cb47f16810a7edb` | work (Owner) | 22:03:30Z | 22:10:22Z | healthy at both edges | 0.1.33-rc.1 | 0 | Knowledgebase and Design system, each started from its tile and opened on its own origin with HTTP 200; the chat answered | 0.1.10-preview.20261121.1 |
| `7d3f2189170e39ea` | work (services) | 22:03:35Z | 22:10:27Z | healthy at both edges | 0.1.33-rc.1 | 0 | none to start: its one tile is the Organization's AI pool service | 0.1.2-lazurio.6 |
| `9289bc065828421b` | work (team) | 22:04:02Z | 22:10:52Z | healthy at both edges | 0.1.33-rc.1 | 0 | none to start: Apps shows 0 module tiles | 0.1.2-lazurio.6 |
| `c04fe553256c9e52` | work (member) | 22:04:06Z | 22:10:57Z | healthy at both edges | 0.1.33-rc.1 | 0 | Knowledgebase, started from its tile and opened with HTTP 200; the chat answered | 0.1.9-lazurio.2 |
| `bce5a5489ecd7010` | personal (Owner) | 22:03:26Z | 22:10:19Z | healthy at both edges | 0.1.33-rc.1 | 0 | none to start: Apps shows 0 module tiles; the introduction and archive readings above | 0.1.10-preview.20261130.1 |

The Team Environment is listed as `work`, because the record's kinds are `work` and `personal`.

**Not in this record:** the member test account's Personal Environment was read at both edges: `healthy`, running and active `0.1.24`. No lane moves it to a candidate. Its readings are the failed optional steps of R1 and R2.

## Not verified

- Safari, Firefox and a real phone (the 390 px readings were taken in Chromium).
- What a tap on the archive's folder chip does in Buddy's small window at 390 px; it showed nothing visible.
