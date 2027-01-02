# Ring 0 and the canary stage of v0.1.43, 2027-01-02

**The record of 0.1.43 is `v0.1.43-rc.7` (`0ae0211b`):** [`qualification/canary/v0.1.43-rc.7.json`](../../qualification/canary/v0.1.43-rc.7.json), added by the same pull request as this file. Its canary stage ran 2027-01-02 10:23:47Z–13:30:16Z and is green. Complete readings on every Machine begin at 13:07:00Z; the Organization Owner accepted the stage with that gap ([decision](https://github.com/Lazurio/LazurioPlatform/pull/1957#issuecomment-8308540305)), and what is known about the time before has [its own section](#the-stage-before-130700z).

**This record is not a release.** `main` moved past the candidate (#1923, #1924, #1954), so the final `v0.1.43` needs a release commit whose parent is this record's merge and whose tree is `0ae0211b`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. Publication waits for the release owner's explicit approval.

## The candidate

- Tag `v0.1.43-rc.7` on `0ae0211b19bcf225bc1c1fb8c918875fc2cfb02e`. [Release run 53198875812](https://github.com/Lazurio/LazurioPlatform/actions/runs/53198875812): success on its second attempt, published 2027-01-01 21:27:08Z. The first attempt built nothing: one test with two clocks failed on the turn of a second (#1591, repaired on `main` by #1954). The product was not affected.
- linux-x64: sha256 `390d9999c4f1263fcf5e9426e9864261be96768fc1f5d73d9e25ef4f45d8af50`, 152 706 512 B. `lazurio.sigstore.json`: sha256 `e4f32f408aea305f8644107a23ae80388f7fda74bcac44a9879b33d8b4a1b259`, 11 731 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at `refs/tags/v0.1.43-rc.7` accepts them.
- [Qualification run 53202205778](https://github.com/Lazurio/LazurioPlatform/actions/runs/53202205778): success on its first attempt, all seven journeys.
- Independent QA of the same bytes: [PASS](https://github.com/Lazurio/LazurioPlatform/commit/0ae0211b19bcf225bc1c1fb8c918875fc2cfb02e#commitcomment-218230255), ten scenarios of ten.

## The rollout

The same six Machines as for 0.1.42: all five Environments of the pilot Organization and the Owner test account's Personal Environment, one change at a time.

| Machine | Kind | Change | Applied | Checks of this Machine |
| --- | --- | --- | --- | --- |
| `c04fe553256c9e52` | work | LazurioExampleOrganization/infra#808 | 2027-01-01 21:40–22:05Z | 22 of 22 |
| `4cb47f16810a7edb` | work | #809 | 2027-01-01 22:20–22:40Z | 24 of 24 |
| `4550053009501cde` | work | #814 | 2027-01-02 08:38–08:55Z | 19 of 19 |
| `7d3f2189170e39ea` | work | #816 | 2027-01-02 09:36–10:12Z | 25 of 25 |
| `9289bc065828421b` | work | #816 | the same run | 21 of 21 |
| `bce5a5489ecd7010` | personal | #815 | 2027-01-02 10:17–10:26Z | 21 of 22 |

The one check of the Personal Environment that does not pass is `unknown`: the Owner's own acceptance, which an apply cannot give. Two later changes did not touch the Platform: #810 moved `4cb47f16810a7edb` to Lazurio Chat (Beta) with all its Chats, and #811 brought Lazurio Bots to `c04fe553256c9e52`.

## The stage

**From 10:23:47Z, when the last of the six Machines started on the candidate, to the green light at 13:30:16Z.** Two sources cover the measured part together:

- **The CLI on every Machine,** one script run in a terminal on all six at the same time: `lazurio update status --json`, `lazurio recover --json` and `systemctl --user show lazurio-launchpad.service`.
- **Readings from outside,** 13:07:00–13:20:26Z and 13:22:39–13:30:53Z. Signed in as the two test accounts, each Environment's own Launchpad was asked every few seconds for `GET /api/recovery` and `GET /api/update/status`.

**A deliberate restart of all six at 13:10:10Z.** Just before it and again at the latest 0.7 seconds after, every Machine answered running and active `0.1.43-rc.7`, `healthy` with all five checks `ok`, `NRestarts` 0.

**The end of the stage:**

| Machine | Kind | Read at | Running and active | `recover` | `NRestarts` | The same process since | Readings from outside | Not ok |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `4cb47f16810a7edb` | work | 13:30:14.973Z | `0.1.43-rc.7` | `healthy`, 5 of 5 `ok` | 0 | 13:10:10Z | 184 | 0 |
| `7d3f2189170e39ea` | work | 13:30:14.984Z | `0.1.43-rc.7` | `healthy`, 5 of 5 `ok` | 0 | 13:10:10Z | 184 | 0 |
| `9289bc065828421b` | work | 13:30:14.990Z | `0.1.43-rc.7` | `healthy`, 5 of 5 `ok` | 0 | 13:10:10Z | 184 | 0 |
| `c04fe553256c9e52` | work | 13:30:15.006Z | `0.1.43-rc.7` | `healthy`, 5 of 5 `ok` | 0 | 13:23:48Z, the deliberate restart below | 184 | 0 |
| `4550053009501cde` | work | 13:30:15.116Z | `0.1.43-rc.7` | `healthy`, 5 of 5 `ok` | 0 | 13:10:10Z | 184 | 0 |
| `bce5a5489ecd7010` | personal | 13:30:15.116Z | `0.1.43-rc.7` | `healthy`, 5 of 5 `ok` | 0 | 13:10:10Z | 183 | 0 |

The green light was given on this last answer; the record's `end` is the next whole second. Every one of the 1,103 readings from outside had the candidate running and active, `healthy` with five checks `ok`, the Launchpad's health on the candidate and `NRestarts` 0. Within each of the two series the longest gap on any Machine was 11.2 seconds.

- **Real work, 13:23:48–13:23:49Z,** on `c04fe553256c9e52`, from a terminal in its Chat: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose; a second later `recover` was `healthy` and `update status` on the candidate. Chat kept running.
- **The smoke test.** The standard suite as the Owner and a member, each run in a clean browser signed in from zero: sign-in, the Environments, Apps, the Chat answered, refusals, sign-out. Four runs, 17 of 17 required steps each: 13:10:54–13:12:49Z in Czech, 13:13:00–13:15:10Z in English, 13:17:32–13:19:07Z and, after the last restart, 13:24:19–13:26:38Z in Czech. Two of its 14 optional steps, both the member's, were inconclusive in all four: one waits for a role to be withdrawn in an application, the other's network path does not exist.
- **Module starts, 13:11:49–13:12:21Z:** all eight applications opened from their cards in Lazurio Chat (Beta), on the Owner's and on the member's Work Environment. The other Environments were not opened for this.
- **Recovery issues:** the public repository has none with the label `recovery`, and none found by a search for `0.1.43-rc.7` reports one (13:35Z).

**A first attempt at two of these steps failed in the test's own scripts.** The real work was not done at 13:17Z although its script said so, because it had not opened the terminal, and the end reading of `4550053009501cde` at 13:20Z was lost to a garbled command. Both were noticed from the screenshots and done again, with a new suite and a new end on all six. That is why the readings from outside have two series.

## The stage before 13:07:00Z

Nobody read all six Machines at the start edge, 10:23:47Z, so G.3 is not met to the letter there, as with 0.1.42. The Organization Owner accepted that gap on 2027-01-02 for this candidate only ([decision](https://github.com/Lazurio/LazurioPlatform/pull/1957#issuecomment-8308540305)); it does not approve the release. What was read about that time shows no fault:

- **The journal of `lazurio-launchpad.service` on every Machine,** read there 13:32:07–13:34:02Z: since 2027-01-01 21:00Z, before the first of them received the candidate, no line about Recovery mode, an uncaught error, a panic or a core dump. A Launchpad enters Recovery mode only when it starts.
- **The same process from its start to the deliberate restart,** with `NRestarts` 0:

  | Machine | One process until 13:10:10Z since |
  | --- | --- |
  | `4cb47f16810a7edb` | 2027-01-01 23:19:58Z |
  | `c04fe553256c9e52` | 07:33:46Z |
  | `4550053009501cde` | 08:50:16Z |
  | `7d3f2189170e39ea` | 09:55:31Z |
  | `9289bc065828421b` | 10:06:13Z |
  | `bce5a5489ecd7010` | 10:23:47Z, the last of the six |

- **Each apply's own readback** after its change, in the table of the rollout.

## The Platform's screens in Lazurio Chat (Beta)

Most of 0.1.43 is about them. On `c04fe553256c9e52` with Lazurio Chat `0.1.18-lazurio.9` the whole acceptance passed on 2027-01-01, 22:06–22:10Z, 30 steps of 30, among them Files, the browser in the panel, Settings and Approvals ([result](https://github.com/LazurioExampleOrganization/infra/pull/808#issuecomment-8292138629)).

## Found during the stage

- **An application that runs in PROD first leads to its STAGING version** for about four seconds after Apps are opened in Chat (#1956). It stops nobody from working, and nothing says which of the two opens.

## What this stage does not show

- **Safari on a real Mac and a real phone.** Only Chromium was used.
- **Slow failures.** The part measured on every Machine took 24 minutes. Two Machines had run the candidate since the day before, the other four for between three and five hours.
- **The three Environments with the older Chat in use:** they were read and their Chat opened, nobody worked there. On `9289bc065828421b` Codex is not signed in.
- **Real agents on this candidate.** They were tried on `v0.1.43-rc.6`; the instructions of a Work Environment changed by one sentence since.
- **`linux-arm64`:** its digest and provenance were verified, it was not run.
