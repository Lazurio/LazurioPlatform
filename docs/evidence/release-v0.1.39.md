# Ring 0 and the canary stage of v0.1.39, 2026-12-08 and 09

**The record of 0.1.39 is `v0.1.39-rc.2` (`d149801f`):** [`qualification/canary/v0.1.39-rc.2.json`](../../qualification/canary/v0.1.39-rc.2.json), added by the same pull request as this file. Its canary stage ran 2026-12-09 03:37:43Z–03:48:33Z and is green.

**This record is not a release.** `main` moved past the candidate before this record, so the final `v0.1.39` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `d149801f`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**Why 0.1.39 now.** The release owner cut it after the fixes of the first-run tour (#1521 for #1519 and #1520), which people met while being onboarded, and the device kit for `scp` (#1522). It also carries #1507 and #1513, which the next step of the native chat pairing needs on Ring 0.

**Why rc.2 on the same commit.** The canary of `v0.1.39-rc.1` ran green, but its record could not show the CLI `lazurio recover` reading at its stage's start: the last activation (20:51:58Z) came before the watches started (21:09:37Z). The release owner's coordinator decided a new candidate on the same commit, `v0.1.39-rc.2`, whose stage starts inside watches already running. rc.2 carries no other content. rc.1's canary is kept below as history.

## The candidate

- Tag `v0.1.39-rc.2` on `main` `d149801f`, the same commit as rc.1 (below). Release run 48178826535: success on its first attempt, published 2026-12-08 22:50:16Z after the release owner's approval in the `release` environment.
- linux-x64: sha256 `5bafd7db8bf8646e2164b88667143581b7a9714ceb597409bb6b1cc36b24e293`, 103 597 536 B. `lazurio.sigstore.json`: sha256 `cbef981106319c7aa51c135867a371038ca1aa0e020c3e3a8e29b8dcd82aab5e`, 11 647 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at `refs/tags/v0.1.39-rc.2` accepts the manifest, the binary and `install.sh`.
- Qualification `qualify.yml` run 48180610014: success on its first attempt, 22:53Z: J1–J7 ok on linux-x64, J1–J6 ok on darwin-arm64.
- What `d149801f` carries against `v0.1.38` is in rc.1's section below.

## The rollout of rc.2

- **The Owner test account's Personal Environment** (LazurioExampleOrganization/infra#601): merged 2026-12-08 23:11:34Z; the operator lane's apply ran from the station under its lock 23:12:46–23:23:04Z: `success`, `conformant`; the only checks not passed are `personal-ai-pool-accounts` and `personal-owner-acceptance`, a person's steps. A watch read the Environment every ~3 s through the apply (23:12:24–23:23:28Z, 210 readings): `recover` `healthy` throughout, `NRestarts` 0; the Launchpad started the candidate at 23:19:46Z.
- **The four tailnet guests** (#600): after Machines v0.12.301 on the lane (#599, applied 00:20–00:47Z) and after the nightly guest backup (01:33:12–03:06:35Z, `ok`; no `vzdump` and no backup lock at 03:10Z), a fresh CI Plan at 03:13Z matched the committed one. Merged 03:15:48Z; push run 48219540089 applied 03:16:05–03:47:07Z: `success`, `conformant`; the only check not passed is a person's acceptance of `release-probe`'s data (`unknown`), as after #599.

## The stage

**The stage runs from 03:37:43Z, when the last in-scope Machine started the candidate, to the Owner test account's green light at 03:48:33Z.** One continuous window of watches covers it with both edges inside: started at 03:13:47Z, before #600's merge and every guest's activation, stopped at 03:50:28Z.

- **The watches:** on each of the five Machines, the CLI read every ~3 s (`lazurio update status --json`, `lazurio recover --json`, the Launchpad unit): the Personal Environment and the Owner's Work Environment over the operator's SSH entry, the other three guests through the host's guest agent as their own user. No gap above 20 s on any Machine. Every reading from 03:13:47Z to 03:50:28Z: `recover` `healthy`, all five checks `ok`, `NRestarts` 0.
- **The activations, from the watches and the unit's journal:** VM 105 at 03:29:34Z, VM 152 at 03:30:28Z, VM 106 at 03:37:42Z and VM 107 at 03:37:43Z restarted their Launchpad on `0.1.39-rc.2`; the Personal Environment ran it since 23:19:46Z (#601).
- **The edges, the CLI read literally:**

  | Machine | Kind | Start edge | End edge | Readings between | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | 03:37:43Z | 03:48:32Z | 255 | 0 |
  | `7d3f2189170e39ea` | work | 03:37:44Z | 03:48:32Z | 109 | 0 |
  | `9289bc065828421b` | work | 03:37:47Z | 03:48:28Z | 108 | 0 |
  | `c04fe553256c9e52` | work | 03:37:48Z | 03:48:30Z | 108 | 0 |
  | `bce5a5489ecd7010` | personal | 03:37:44Z | 03:48:31Z | 210 | 0 |

  The start edge is each Machine's first reading at or after 03:37:43Z, the end edge its last reading at or before 03:48:33Z. At both edges each Machine reads `update status` running and active `0.1.39-rc.2`, `recover` `healthy` with every check `ok`, the Launchpad's health on `0.1.39-rc.2`, and `NRestarts` 0.
- **The journal of `lazurio-launchpad.service`, read on every Machine for 03:10–03:52Z, at 03:55Z:** the only starts are the activations above and one deliberate restart on the Owner's Work Environment (03:47:15Z, the real work); no start on the Personal Environment in the span; no crash, no failure, no line about Recovery mode.

  | Machine | Starts of the unit in the span |
  | --- | --- |
  | `4cb47f16810a7edb` | 03:37:43Z (activation), 03:47:15Z (deliberate) |
  | `7d3f2189170e39ea` | 03:30:28Z (activation) |
  | `9289bc065828421b` | 03:29:34Z (activation) |
  | `c04fe553256c9e52` | 03:37:42Z (activation) |
  | `bce5a5489ecd7010` | none (activation 2026-12-08 23:19:46Z) |

- **Why that establishes no Recovery mode between start and end.** Of the five Recovery checks (`docs/recovery-mode.md`, C.1), R1 is decided at every start of the Launchpad, which then serves Recovery mode until it starts again; R3 belongs to an activation; R4 is a crash or a unit that cannot run; R2 keeps the normal page; R5 is evidence on demand. Every start in the span was followed within seconds, with no further start, by CLI readings in normal mode with every check `ok` and the Launchpad's health on the candidate, and the CLI was read every few seconds across the whole span; no crash occurred. So no Machine was in Recovery mode at any time from 03:37:43Z to 03:48:33Z.
- **Real work, 03:47:15–03:47:24Z,** on the Owner's Work Environment: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose; `recover` stayed `healthy` and no user unit failed.
- **The smoke test, 03:47:24–03:49:28Z:** the main path as the Owner test account and then a member, each in a clean browser signed in from zero: 19/19 required steps (sign-in, Apps, the modules Knowledgebase and "Design system" started and opened, the chat answered, the connections, sign-out). Not passed only the optional marketplace step, for both, as in rc.1 and 0.1.38: the check holds an older list of the registry's versions.
- **The Owner's green light, 03:48:33Z, the end.** The Owner test account's last required step ("a new sign-in asks GitHub again") started at 03:48:32.197Z and took 749 ms, so every required step of the Owner had passed at 03:48:32.946Z (the run's `summary.json`; its screenshot is written at 03:48:32.986Z). The record's `end` is the next whole second. The member's run continued until 03:49:28Z, inside the same watches, every reading `healthy`.
- **Recovery issues:** a search of the public repository for issues naming `0.1.39-rc.2`, and of the label `recovery`, found none (2026-12-09 03:55Z).
- **Module starts:** Knowledgebase and "Design system" on the Owner's Work Environment and Knowledgebase on the member's started and opened under the candidate.

## rc.1: its candidate, rollout and canary (history)

### The candidate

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

### The rollout

- **The Owner test account's Personal Environment** (LazurioExampleOrganization/infra#589): merged 18:39:47Z; the operator lane's apply ran from the station under its lock 19:37:39–19:48:33Z: `success`, `conformant`; the only checks not passed are `personal-ai-pool-accounts` and `personal-owner-acceptance`, a person's steps. The same pull request retired the lane's switch for Buddy GEN3's removal, which ran there earlier.
- **The four tailnet guests** (#594, then #593): #594's push run refused before any change (`gateway-admission-denied`, `recovery_not_required`), because a one-use recovery reference of the lane's previous recovery was still in `main`. #593 removed it and carried a fresh Plan; its push run 48152965786 applied 20:26:05–21:04:41Z: `success`, `conformant`, 147 checks `pass`, 1 `unknown` (a person's acceptance of `release-probe`'s data). Every `vm-*-release` and `vm-*-resident-config` check that failed before the apply passes after it.

### The canary of rc.1

This canary ran green, but its record was not accepted: no CLI `recover` was read at its start (below). It is kept as history; the record of 0.1.39 is rc.2's above.

**The stage runs from 20:51:58Z, when the last in-scope Machine started the candidate, to the Owner test account's green light at 22:25:40Z.** It is established by two kinds of evidence together: the CLI read continuously in three windows, and the Launchpad unit's journal on every Machine over the whole span.

- **The start, 20:51:58Z:** the push run of #593 restarted each guest's Launchpad on `0.1.39-rc.1` (105 at 20:39:34Z, 152 at 20:41:19Z, 107 at 20:51:24Z, 106 at 20:51:58Z); the Personal Environment had started it at 19:44:42Z (#589). The apply's readback at 21:04Z found every `vm-*-release` and `vm-*-launchpad-platform` check `pass`. No CLI `recover` was read at 20:51:58Z itself; the first CLI reading of every Machine is at 21:09:37–21:09:42Z, healthy, with no unit start in between (below).
- **The journal of `lazurio-launchpad.service`, read on every Machine for 20:30–22:30Z (the Personal Environment from 19:30Z), read on 2026-12-08 between 22:31Z and 22:34Z:** the only starts are the candidate's activations above and two deliberate restarts on the Owner's Work Environment (21:15:06Z and 22:24:29Z, the real work); no crash, no other start, no line about Recovery mode.

  | Machine | Starts of the unit in the span |
  | --- | --- |
  | `4cb47f16810a7edb` | 20:51:24Z (activation), 21:15:06Z and 22:24:29Z (deliberate) |
  | `7d3f2189170e39ea` | 20:41:19Z (activation) |
  | `9289bc065828421b` | 20:39:34Z (activation) |
  | `c04fe553256c9e52` | 20:51:58Z (activation) |
  | `bce5a5489ecd7010` | 19:44:42Z (activation) |

- **Why that establishes no Recovery mode between start and end.** Of the five Recovery checks (`docs/recovery-mode.md`, C.1), R1 is decided at every start of the Launchpad, which then serves Recovery mode until it starts again; R3 belongs to an activation; R4 is a crash or a unit that cannot run; R2 keeps the normal page; R5 is evidence on demand. Each start in the span was followed, with no further start, by CLI readings in normal mode with every check `ok` and the Launchpad's health on the candidate; no crash occurred. So no Machine was in Recovery mode at any time from 20:51:58Z to 22:25:40Z.
- **The CLI read continuously** (`update status`, `recover`, the unit) in three windows, every reading `healthy`, the candidate running and active, 0 not ok: 21:09:37–21:22:54Z, 22:13:24–22:17:46Z and 22:23:44–22:27:21Z. The end edge lies in the last:

  | Machine | Kind | `update status` | `recover` 21:09Z / 22:27Z | Readings (three windows) | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | running and active `0.1.39-rc.1` | healthy / healthy | 314 + 103 + 86 | 0 |
  | `7d3f2189170e39ea` | work | running and active `0.1.39-rc.1` | healthy / healthy | 131 + 43 + 35 | 0 |
  | `9289bc065828421b` | work | running and active `0.1.39-rc.1` | healthy / healthy | 132 + 44 + 36 | 0 |
  | `c04fe553256c9e52` | work | running and active `0.1.39-rc.1` | healthy / healthy | 131 + 43 + 35 | 0 |
  | `bce5a5489ecd7010` | personal | running and active `0.1.39-rc.1` | healthy / healthy | 252 + 81 + 67 | 0 |

  `NRestarts` was 0 on every Machine in every reading.
- **Real work, 22:24:29–22:24:38Z,** on the Owner's Work Environment: `lazurio machine folder-refresh` answered `unchanged`; the Launchpad was restarted on purpose; `recover` stayed `healthy` and no user unit failed. (Also at 21:15:06Z, with the same result.)
- **The smoke test, 22:24:38–22:26:36Z:** the main path as the Owner test account and a member, each in a clean browser signed in from zero: 19/19 required steps (sign-in, Apps, the modules Knowledgebase and "Design system" started and opened, the chat answered, the connections, sign-out); not passed only the optional marketplace step, for both, as in 0.1.38. **The Owner's green light: 22:25:40Z, the end.**
- **Recovery issues:** a search of the public repository for issues naming `0.1.39-rc.1`, and of the label `recovery`, found none (2026-12-08 22:14Z and again 22:28Z, after the end).
- **Module starts:** Knowledgebase and "Design system" on the Owner's Work Environment and Knowledgebase on the member's started and opened under the candidate, as they did before it.

#### Other steps and runs in rc.1's span

- **The first window, 21:09:37–21:22:54Z,** with the same watches: every reading `healthy`, 0 not ok (314, 131, 132, 131 and 252 readings in the order of the table). Its steps: the persona watch 12/12, R1 12/12, real work, the kit over a non-interactive SSH session 8/8 runs exit 0, the account suite 17/17, tiles 12/12, Buddy's window 12/12. R1 and R2 again leave only the member's reading of a personal Environment outside Ring 0 (on 0.1.34). The first main path and R2 had transient failures (a browser error page for "Design system", no state from the Services Environment's connections, GitHub not answering the password while another thread's short read-only runs used the same accounts); run again at 21:26–21:29Z, R2 passed 12/12 and those steps passed.
- **The chat check.** On the Owner's Work Environment the chat step failed twice in that window on the check, not on the Environment: that Environment ran T3 Code `0.1.14-preview.20261208.1` (installed outside its lane by another thread's trial), which shows its interface in the browser's language (`cs-CZ`), and the check looked only for the English button name "Submit message" while the button is named "Odeslat zprávu"; the screenshot shows the message typed and the send button in place, with no error. With the check accepting both names, the chat answered in every later run.
- **A closing window, 22:13:24–22:17:46Z,** watched the same way: every reading `healthy`, 0 not ok; the Owner's main path passed every required step, the member's sign-in stopped once at a browser error page.
- **The first-run tour** (#1519, #1520) was checked as the Owner test account on its Personal Environment on the candidate: 11/11 required steps.

## SSH host keys

- **Personal Environment:** ED25519 `SHA256:Ffn631M6m0XMDFxhgTvv0jPDpZTZvdz+wRpDVsWEWcg`, ECDSA `SHA256:+BVNZcnhhfIbX0vdj8/LknPYbVGZS7fFfhYuTgCnt1o`, RSA `SHA256:c9vmmMgiT2cmHYnKxsZ9Bw5wcbE8ibb8SLfCes9sO5M`, read in rc.1's first window when the watches started (21:10:19Z) and after the real work (21:15:35Z): the same, and the same as for 0.1.38. rc.2's stage did not read them again; rc.2 is the same commit and its apply changed only the Platform's pin.

## The Brain transfer test

0.1.39 changes Buddy's instructions (#1472), so the transfer test between Claude Code and Codex ran in full as the gate of this version, on the Owner test account's Personal Environment, 2026-12-08 21:42:22–21:54:44Z, on `v0.1.39-rc.1`. rc.2 is the same commit `d149801f`, so the result holds for rc.2 and the final; the test's owner confirmed that 0.1.39 needs no new test, since it does not carry the later change to Buddy's files (#1476) (HumanAndMachine-ai/Machines#1870, 2026-12-08 23:54Z).

**Part A, the five points, passed:** the commit `d149801f`, the revision `base-instructions-188` in both `AGENTS.md` files, the default voice without own instructions, gbrain `0.60.733.0-lazurio.4` pinned and running with search by meaning on, and T3 Code `0.1.14-preview.20261208.2` (the lane pins `0.1.10-lazurio.7`, a minimum; the test's owner chose to run on what the Environment had). That preview and the stable `0.1.14-lazurio.1` point to the same commit `5ca3ce41`, so the result holds for the stable too. Of the 28 generated files, 23 differ only by the header and 5 in content, all five by #1472: Buddy's `AGENTS.md` (sections "What you do", "What you reach", "What always holds" and "How you speak"), the skill `buddy-vlakna` in both of Buddy's roots, the Environment's `AGENTS.md` ("How work goes here") and `manual/working-here.md`.

**Part B, the transfer itself, passed in both directions:**

| Set | Buddy wrote (5 turns) | Fresh threads asked | Answers with every mark | Source in the Brain | Tool memory used |
| --- | --- | --- | --- | --- | --- |
| Claude → Codex, 21:42–21:47Z | on Claude | on Codex | 5/5 | 5/5 | 0 |
| Codex → Claude, 21:47–21:54Z | on Codex | on Claude | 5/5 | 5/5 | 0 |

In both sets the Brain criterion of 0.1.34 held: an open decision stood as one line under "waiting for a decision" on Buddy's priority page, a fresh thread on the other tool found it without its name, after the answer to Buddy the line was gone and a "decided" fact took its place, and a second fresh thread did not offer it as open. Every answer of Buddy carried the trial voice and own instruction, and the Brain's page and menu are named "Brain". The trial facts were invalidated afterwards, the settings put back to the defaults and the persona signed out. The result, in the test owner's words, unchanged:

> Zkouška přenosu do Brainu prošla 8. 12. 21:42–21:54Z na `0.1.39-rc.1` (`d149801f`, `base-instructions-188`, gbrain `0.60.733.0-lazurio.4`) na T3 `0.1.14-preview.20261208.2` (commit `5ca3ce41`, stejný jako stabilní `0.1.14-lazurio.1`): oba směry Claude Opus 5.5 ↔ Codex GPT-6.2-Sol, vždy pět dohod se zdrojem v Brainu, kritérium Brainu z 0.1.34 (otevřené rozhodnutí na jednom řádku `buddy/priority`, po odpovědi uzavřené a druhým čerstvým vláknem nenabídnuté), vlastní pokyn a tón i název Brain; obsahem se v `~/Buddy` mění jen to, co přineslo #1472.

The gate of a version that changes Buddy is met.
