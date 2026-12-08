# Ring 0 and the canary stage of v0.1.39, 2026-12-08

**The record of 0.1.39 is `v0.1.39-rc.1` (`d149801f`):** [`qualification/canary/v0.1.39-rc.1.json`](../../qualification/canary/v0.1.39-rc.1.json), added by the same pull request as this file. Its canary stage ran 2026-12-08 22:23:49Z–22:25:40Z inside one window watched continuously on every Machine, and is green.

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

The record's stage is **stage 2, 2026-12-08 22:23:49Z–22:25:40Z**, inside one window watched continuously on every Machine, 22:23:44–22:27:21Z. The review of this record asked for a stage whose start and green light both fall inside one continuously observed window; the earlier windows below are supporting observations, not the stage. The watches read the CLI (`lazurio update status --json`, `lazurio recover --json`) and the Launchpad unit on all five Machines every few seconds: the three hosted work Machines through the host's guest agent, as each Machine's own user, and the Owner test account's Work and Personal Environments over their operator paths. Every Machine already ran the candidate when the watches started.

- **The start edge, 22:23:49Z:** the first reading of the last Machine, every Machine on `0.1.39-rc.1`, `recover` healthy with every check `ok`.
- **Real work, 22:24:29–22:24:38Z,** on the Owner's Work Environment: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose; `recover` stayed `healthy` with every check `ok` and no user unit failed.
- **The smoke test, 22:24:38–22:26:36Z:** the main path as the Owner test account and a member, each in a clean browser signed in from zero: 19/19 required steps (sign-in, Apps, the modules Knowledgebase and "Design system" started and opened, the chat answered, the connections, sign-out); not passed only the optional marketplace step, for both, as in 0.1.38. **The Owner's green light: 22:25:40Z, the end edge.**
- **Per Machine, both window edges:**

  | Machine | Kind | `update status` at both edges | `recover` 22:23Z / 22:27Z | Readings | Not ok | Launchpad unit at both edges |
  | --- | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | running and active `0.1.39-rc.1` | healthy / healthy | 86 | 0 | `NRestarts` 0; started 21:15:06Z, then 22:24:29Z (the real work's deliberate restart) |
  | `7d3f2189170e39ea` | work | running and active `0.1.39-rc.1` | healthy / healthy | 35 | 0 | `NRestarts` 0; started 20:41:19Z |
  | `9289bc065828421b` | work | running and active `0.1.39-rc.1` | healthy / healthy | 36 | 0 | `NRestarts` 0; started 20:39:34Z |
  | `c04fe553256c9e52` | work | running and active `0.1.39-rc.1` | healthy / healthy | 35 | 0 | `NRestarts` 0; started 20:51:58Z |
  | `bce5a5489ecd7010` | personal | running and active `0.1.39-rc.1` | healthy / healthy | 67 | 0 | `NRestarts` 0; started 19:44:42Z |

- **No Recovery mode between the edges:** every reading of the window is `healthy` with every check `ok` (R2 `update-state-invalid` and R5 `self-check-failed` among them) and the candidate running and active; no unit restarted except the deliberate one.
- **Recovery issues:** a search of the public repository for issues naming `0.1.39-rc.1`, and of the label `recovery`, found none (2026-12-08 22:14Z and again 22:28Z, after the stage).
- **Module starts:** Knowledgebase and "Design system" on the Owner's Work Environment and Knowledgebase on the member's started and opened under the candidate, as they did before it.

### Supporting observations before stage 2

- **The first window, 21:09:37–21:22:54Z,** with the same watches: every reading `healthy`, 0 not ok (314, 131, 132, 131 and 252 readings in the order of the table). Its steps: the persona watch 12/12, R1 12/12, real work, the kit over a non-interactive SSH session 8/8 runs exit 0, the account suite 17/17, tiles 12/12, Buddy's window 12/12. R1 and R2 again leave only the member's reading of a personal Environment outside Ring 0 (on 0.1.34). The first main path and R2 had transient failures (a browser error page for "Design system", no state from the Services Environment's connections, GitHub not answering the password while another thread's short read-only runs used the same accounts); run again at 21:26–21:29Z, R2 passed 12/12 and those steps passed.
- **The chat check.** On the Owner's Work Environment the chat step failed twice in that window on the check, not on the Environment: that Environment ran T3 Code `0.1.14-preview.20261208.1` (installed outside its lane by another thread's trial), which shows its interface in the browser's language (`cs-CZ`), and the check looked only for the English button name "Submit message" while the button is named "Odeslat zprávu"; the screenshot shows the message typed and the send button in place, with no error. With the check accepting both names, the chat answered in every later run.
- **A closing window, 22:13:24–22:17:46Z,** watched the same way: every reading `healthy`, 0 not ok; the Owner's main path passed every required step, the member's sign-in stopped once at a browser error page.
- **The first-run tour** (#1519, #1520) was checked as the Owner test account on its Personal Environment on the candidate: 11/11 required steps.

## SSH host keys

- **Personal Environment:** ED25519 `SHA256:Ffn631M6m0XMDFxhgTvv0jPDpZTZvdz+wRpDVsWEWcg`, ECDSA `SHA256:+BVNZcnhhfIbX0vdj8/LknPYbVGZS7fFfhYuTgCnt1o`, RSA `SHA256:c9vmmMgiT2cmHYnKxsZ9Bw5wcbE8ibb8SLfCes9sO5M`, read when the watches started (21:10:19Z) and after the real work (21:15:35Z): the same, and the same as for 0.1.38.

## The Brain transfer test

0.1.39 changes Buddy's instructions (#1472), so the transfer test between Claude Code and Codex ran in full as the gate of this version, on the Owner test account's Personal Environment, 2026-12-08 21:42:22–21:54:44Z.

**Part A, the five points, passed:** the commit `d149801f`, the revision `base-instructions-188` in both `AGENTS.md` files, the default voice without own instructions, gbrain `0.60.733.0-lazurio.4` pinned and running with search by meaning on, and T3 Code `0.1.14-preview.20261208.2` (the lane pins `0.1.10-lazurio.7`, a minimum; the test's owner chose to run on what the Environment had). That preview and the stable `0.1.14-lazurio.1` point to the same commit `5ca3ce41`, so the result holds for the stable too. Of the 28 generated files, 23 differ only by the header and 5 in content, all five by #1472: Buddy's `AGENTS.md` (sections "What you do", "What you reach", "What always holds" and "How you speak"), the skill `buddy-vlakna` in both of Buddy's roots, the Environment's `AGENTS.md` ("How work goes here") and `manual/working-here.md`.

**Part B, the transfer itself, passed in both directions:**

| Set | Buddy wrote (5 turns) | Fresh threads asked | Answers with every mark | Source in the Brain | Tool memory used |
| --- | --- | --- | --- | --- | --- |
| Claude → Codex, 21:42–21:47Z | on Claude | on Codex | 5/5 | 5/5 | 0 |
| Codex → Claude, 21:47–21:54Z | on Codex | on Claude | 5/5 | 5/5 | 0 |

In both sets the Brain criterion of 0.1.34 held: an open decision stood as one line under "waiting for a decision" on Buddy's priority page, a fresh thread on the other tool found it without its name, after the answer to Buddy the line was gone and a "decided" fact took its place, and a second fresh thread did not offer it as open. Every answer of Buddy carried the trial voice and own instruction, and the Brain's page and menu are named "Brain". The trial facts were invalidated afterwards, the settings put back to the defaults and the persona signed out. The result, in the test owner's words, unchanged:

> Zkouška přenosu do Brainu prošla 8. 12. 21:42–21:54Z na `0.1.39-rc.1` (`d149801f`, `base-instructions-188`, gbrain `0.60.733.0-lazurio.4`) na T3 `0.1.14-preview.20261208.2` (commit `5ca3ce41`, stejný jako stabilní `0.1.14-lazurio.1`): oba směry Claude Opus 5.5 ↔ Codex GPT-6.2-Sol, vždy pět dohod se zdrojem v Brainu, kritérium Brainu z 0.1.34 (otevřené rozhodnutí na jednom řádku `buddy/priority`, po odpovědi uzavřené a druhým čerstvým vláknem nenabídnuté), vlastní pokyn a tón i název Brain; obsahem se v `~/Buddy` mění jen to, co přineslo #1472.

The gate of a version that changes Buddy is met.
