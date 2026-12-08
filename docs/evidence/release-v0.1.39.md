# Ring 0 and the canary stage of v0.1.39, 2026-12-08

**The record of 0.1.39 is `v0.1.39-rc.1` (`d149801f`):** [`qualification/canary/v0.1.39-rc.1.json`](../../qualification/canary/v0.1.39-rc.1.json), added by the same pull request as this file. Its canary stage ran 2026-12-08 21:09:42Z–21:22:54Z, with a repeated main path and R2 until 21:29:34Z, and is green for the Platform.

**This record is not a release.** `main` moved past the candidate before this record, so the final `v0.1.39` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `d149801f`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**Why 0.1.39 now.** The release owner cut it after the fixes of the first-run tour (#1521 for #1519 and #1520), which people met while being onboarded, and the device kit for `scp` (#1522). It also carries #1507 and #1513, which the next step of the native chat pairing needs on Ring 0.

## The candidate

- Tag `v0.1.39-rc.1` on `main` `d149801f`, cut 2026-12-08 13:50Z on a `main` green with macOS (`check.yml` run 48065865184). Against the tree of `v0.1.38` (`328e3ebc`) it carries, besides the records of 0.1.38 (#1498, #1506):
  - #1472 and #1496: the first batch of principles in the instructions, agents' own writes into the person's instructions, mandate proposals and AI labels; an undone line stays undone in every thread and tool;
  - #1521: the first-run tour beside the open right panel, and the GitHub step settles without a reload (#1519, #1520);
  - #1522: `lazurio device kit --alias --file`, the finished kit for `scp` (#1419);
  - #1507 and #1513: native chat pairing over explicit lease binding, Work → Team links, and live PeerLink leases (decision 0252);
  - #1505, #1503, #1511, #1384, #1493: the Brain's open map without a reload, the Files folder bar, the T3 Code 0.0.x gates gone from Chat, the process guard ends with its group, child processes through the Environment's proxy;
  - #1490 and #1492: Buddy GEN3 cleanup (Delegace and Telegram leave the Platform);
  - #1499 and #1524: module readiness refuses what the application host refuses, and its macOS test fix (#1523); #1501, #1500, #1525;
  - decisions 0248, 0249 and 0260 (#1449, #1467, #1518).
- Release run 48074574810: success on its second attempt. The first attempt's `Build darwin-arm64` got no hosted runner within 15 minutes (no step ran); the release owner had its failed jobs run again. The prerelease was published at 18:28:33Z after the release owner's approval.
- linux-x64: sha256 `1c6f4aef68c44e1050dc73e0ad9e16935a61f57c21984c0019303b020a4202ae`, 103 597 536 B. `lazurio.sigstore.json`: sha256 `970b5dda24765de27dc6c5223cc814a5f98ce45fcffccc151d4600b8a2af916a`, 11 792 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at `refs/tags/v0.1.39-rc.1` accepts the manifest, the binary and `install.sh`.
- Qualification `qualify.yml` run 48130648864: success on its second attempt (the first attempt's `J5 on macos-15` got no runner and ran no step), 18:53Z. `v0.1.39-rc.1 is qualified: J1 J2 J3 J4 J5 J6 J7 ok on linux-x64, J1 J2 J3 J4 J5 J6 ok on darwin-arm64.`

## The rollout

- **The Owner test account's Personal Environment** (LazurioExampleOrganization/infra#589): merged 18:39:47Z; the operator lane's apply ran from the station under its lock 19:37:39–19:48:33Z: `success`, `conformant`; the only checks not passed are `personal-ai-pool-accounts` and `personal-owner-acceptance`, a person's steps. The same pull request retired the lane's switch for Buddy GEN3's removal, which ran there earlier.
- **The four tailnet guests** (#594, then #593): #594's push run refused before any change (`gateway-admission-denied`, `recovery_not_required`), because a one-use recovery reference of the lane's previous recovery was still in `main`. #593 removed it and carried a fresh Plan; its push run 48152965786 applied 20:26:05–21:04:41Z: `success`, `conformant`, 147 checks `pass`, 1 `unknown` (a person's acceptance of `release-probe`'s data). Every `vm-*-release` and `vm-*-resident-config` check that failed before the apply passes after it.

## The stage

The stage read the CLI `lazurio recover --json` on all five Machines continuously: the three hosted work Machines through the host's guest agent, as each Machine's own user, and the Owner test account's Work and Personal Environments over their operator paths. Every Machine already ran the candidate when the watches started.

- **The start edge, 21:09:42Z:** the first reading of the last Machine, every Machine on `0.1.39-rc.1`, `recover` healthy with every check `ok`.
- **The end edge, 21:22:54Z.**
- **Per Machine, CLI `recover` at both edges:**

  | Machine | Kind | At the start edge | At the end edge | Readings between | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | 21:09:37Z healthy | 21:22:51Z healthy | 314 | 0 |
  | `7d3f2189170e39ea` | work | 21:09:42Z healthy | 21:22:50Z healthy | 131 | 0 |
  | `9289bc065828421b` | work | 21:09:39Z healthy | 21:22:52Z healthy | 132 | 0 |
  | `c04fe553256c9e52` | work | 21:09:40Z healthy | 21:22:48Z healthy | 131 | 0 |
  | `bce5a5489ecd7010` | personal | 21:09:39Z healthy | 21:22:51Z healthy | 252 | 0 |

- **The steps**, as the Owner test account and a member, each in a clean browser signed in from zero:

  | Step | Required | Optional not passed |
  | --- | --- | --- |
  | The persona watch | 12/12 | none |
  | R1 | 12/12 | the member's reading of a personal Environment outside Ring 0 (on 0.1.34) |
  | Real work on the Work Environment | passed | none |
  | The kit over a non-interactive SSH session | 8/8 runs exit 0 | none |
  | The account suite | 17/17 | none (two optional steps inconclusive) |
  | The main path, repeated | 18/19 | the marketplace step, for both accounts |
  | Tiles | 12/12 | none |
  | Buddy's window | 12/12 | none |
  | R2, repeated | 12/12 | as in R1 |

  - **Real work:** `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose; `recover` stayed `healthy` and no user unit failed.
  - **The repetitions.** The first main path also failed to open the module "Design system" (a browser error page) and read no state from the Services Environment's connections; the first R2 got no answer from GitHub to the password. Another thread's short read-only runs as the same accounts overlapped the stage's start. Run again from 21:26Z, R2 passed 12/12, and both main-path steps passed.
  - **The one required step not passed: the chat on the Owner test account's Work Environment, a fault of the check.** Twice its click on the send button timed out. That Environment ran T3 Code `0.1.14-preview.20261208.1`, installed outside its lane by another thread's trial, which shows its interface in the browser's language (`cs-CZ`); the check looked only for the English name "Submit message", and the button is named "Odeslat zprávu". The screenshot shows the message typed and the send button in place, with no error. The member's chat on the same candidate answered in 2 s. The check now accepts both names; the step runs again once the account is free, and its result is added here.
  - **The first-run tour** (#1519, #1520) was checked as the Owner test account on its Personal Environment on the candidate: 11/11 required steps.

## SSH host keys

- **Personal Environment:** ED25519 `SHA256:Ffn631M6m0XMDFxhgTvv0jPDpZTZvdz+wRpDVsWEWcg`, ECDSA `SHA256:+BVNZcnhhfIbX0vdj8/LknPYbVGZS7fFfhYuTgCnt1o`, RSA `SHA256:c9vmmMgiT2cmHYnKxsZ9Bw5wcbE8ibb8SLfCes9sO5M`, read when the watches started (21:10:19Z) and after the real work (21:15:35Z): the same, and the same as for 0.1.38.

## The Brain transfer test

0.1.39 changes Buddy's instructions (#1472), so the transfer test between Claude Code and Codex runs in full as the gate of this version. Its result is added here before the final is tagged.
