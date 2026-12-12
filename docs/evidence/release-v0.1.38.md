# Ring 0 and the canary stage of v0.1.38, 2026-12-07

**The record of 0.1.38 is `v0.1.38-rc.2` (`328e3ebc`):** [`qualification/canary/v0.1.38-rc.2.json`](../../qualification/canary/v0.1.38-rc.2.json), added by the same pull request as this file. Its canary stage ran 2026-12-07 00:10:08Z–00:34:48Z and is green.

**This record is not a release.** `main` moved past the candidate before this record, so the final `v0.1.38` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `328e3ebc`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**Why rc.2 and not rc.1.** `v0.1.38-rc.1` (`42cd7529`) was published and reached the Owner test account's Personal Environment. The release owner then chose rc.2 to carry #1485 as well: `lazurio buddy gen3 remove` removes the traces of an old Buddy that has neither conversation store, which three hosted Machines are waiting for. rc.1's canary stage was not run.

## The candidate

- Tag `v0.1.38-rc.2` on `main` `328e3ebc`, cut 20:52:18Z on 2026-12-06. Against the tree of `v0.1.37` (`e8385e70`) it carries 26 changes besides the record of 0.1.37 (#1445). Those that change the product:
  - #1455: the Folder's tailnet peers are listed only in the manual, and a refresh over the `AGENTS.md` limit sets the person's voice and own instructions aside, keeps them in the preferences and tells the agent, instead of stopping;
  - #1485: `lazurio buddy gen3 remove` removes traces without either conversation store, with the export `no-sources` (#1484);
  - #1437: Buddy GEN4 knows he reaches every tool of his Environment, `t3`, `openmausbot` and `lazurio` (`src/folder/buddy-gen4.ts`);
  - #1473: `lazurio module create` founds an Organization's declared root slot (#1436);
  - #1479, #1486: the module templates' check run `lazurio-readiness`, portability notes and MS-20;
  - #1471, #1465, #1444, #1442, #1459: the personal space as a target of the Marketplace's adoption, its modules' data at start and the Workspace tabs from its own root (0261);
  - #1438, #1443, #1458: Integrations (a provider that refuses Lazurio's client says so; Figma, Dropbox and WordPress.com; WhatsApp's `logged_out`);
  - #1470: stack profiles release 2027.06 (module-kit v0.10.0);
  - the rest are decisions, docs, the manual, CODEOWNERS and tests (#1440, #1441, #1447, #1450, #1460, #1462, #1469, #1478, #1482, #1487, #1489).
- `check.yml` on `328e3ebc` passed on Linux and macOS on the first attempt (run 47697842133, 20:48:20Z).
- Release run 47700316710: success on its second attempt. The first attempt failed on a flaky test of the Telegram channel (#1494); the release owner chose to run the failed jobs again. The prerelease was published at 21:12:36Z after the release owner's approval.
- linux-x64: sha256 `3a7701ad137594f7492944f436bb888521f6397aa84c58527329a73a79247d8c`, 103 445 984 B. `lazurio.sigstore.json`: sha256 `d0d375c469533225eb79ba00909f0e5bfd0cbd3a2da2a467ed9860b56173de47`, 11 600 B. Both match `manifest.json`.
- Qualification `qualify.yml` run 47702450733: success, 21:14:11Z. `v0.1.38-rc.2 is qualified: J1 J2 J3 J4 J5 J6 J7 ok on linux-x64, J1 J2 J3 J4 J5 J6 ok on darwin-arm64.`

## The rollout

- **The Owner test account's Personal Environment** went first to rc.1 (LazurioExampleOrganization/infra#570, merged 20:02:02Z), then to rc.2 (#575, merged 21:50:38Z). #575's operator lane applied from the station under its lock 23:30:12–23:38:58Z and the engine took the committed Plan: `outcome success`, `conformant`. Its exit 2 is success with user acceptance pending: the only checks not passed are `personal-ai-pool-accounts` and `personal-owner-acceptance`, a person's steps, as on every earlier round of this lane. The side projection `broker_key_projection` reported `projection-source-invalid`; it does not touch the apply.
- **The four tailnet guests** (#569): merged 23:41:09Z, after the stage's watches had started. Push run 47717681990 applied 23:41:11Z–00:22:15Z, `success`, `complete`, `healthy`, `conformant`, 135 checks `pass` and 0 `fail`. The side projection reported `projection-lanes-unreadable`, as for 0.1.36 and 0.1.37.

## The stage

The watches started at 23:39:24Z, before #569's merge, and read the CLI `lazurio recover --json` on all five Machines continuously until the end: the three hosted work Machines through the host's guest agent, as each Machine's own user, and the Owner test account's Work and Personal Environments over their operator paths.

- **The start edge, 00:10:08Z:** the first reading in which the last Machine has `0.1.38-rc.2` running and active, `recover` healthy with every check `ok`. The Personal Environment ran rc.2 from 23:39:26Z with its Launchpad unit active since 23:35:49Z.
- **The end edge, 00:34:48Z.**
- **Per Machine, CLI `recover` at both edges:**

  | Machine | Kind | At the start edge | At the end edge | Readings between | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | 00:10:11Z healthy | 00:34:46Z healthy | 581 | 0 |
  | `7d3f2189170e39ea` | work | 00:10:09Z healthy | 00:34:46Z healthy | 247 | 0 |
  | `9289bc065828421b` | work | 00:10:12Z healthy | 00:34:42Z healthy | 246 | 0 |
  | `c04fe553256c9e52` | work | 00:10:08Z healthy | 00:34:44Z healthy | 247 | 0 |
  | `bce5a5489ecd7010` | personal | 00:10:09Z healthy | 00:34:45Z healthy | 480 | 0 |

  The Personal Environment's unit did not restart from 23:39:26Z to the end (1 067 readings, `NRestarts` 0).
- **The steps**, as the Owner test account and a member, each in a clean browser signed in from zero. Every required step passed:

  | Step | Required | Optional not passed |
  | --- | --- | --- |
  | The persona watch, across the activation | 12/12 | none |
  | R1, after the activation | 12/12 | the member's reading of a personal Environment outside Ring 0 (on 0.1.34) |
  | Real work on the Work Environment | passed | none |
  | The kit over a non-interactive SSH session | 8/8 runs exit 0 | none |
  | The account suite | 17/17 | none (two optional steps inconclusive) |
  | The main path | 19/19 | the marketplace step, for both accounts |
  | Tiles | 12/12 | none |
  | Buddy's window | 12/12 | none |
  | R2, at the end | 12/12 | as in R1 |

  - **Real work:** `lazurio machine folder-refresh` answered `unchanged`. The Launchpad was restarted on purpose; `recover` stayed `healthy` with every check `ok`, and no user unit failed.
  - **The kit:** every kit line of the tag that calls `lazurio` on both of the Owner test account's Environments.
  - **The optional failures** are the same as in 0.1.37's stage.

## The trial of #1455

After the stage, at 00:35:01Z, on the Owner test account's Work Environment: a Folder with an older template revision and the person's voice and own instructions over the `AGENTS.md` limit (8 192 B and 4 096 B). `lazurio update --json` answered `refreshed` with `personTextWithheld: true`, and the text output told the agent the sentence for the person. `AGENTS.md` came out at 26 442 B with the notice and without the person's text; the preferences kept both texts whole; a second refresh answered `unchanged` with the finding. PASS.

**Putting the Folder back:** the trial's own restore wrote the preferences by hand and left the Folder `blocked` with `incomplete-state`. It was put right with the official commands (`lazurio folder instructions clear`, `lazurio profile-update --voice-default`) before 00:39Z: `AGENTS.md` is byte-identical to the one before the trial and `lazurio doctor` reports what it reported before. The trial script now restores only through these commands.

## SSH host keys

- **Personal Environment:** ED25519 `SHA256:Ffn631M6m0XMDFxhgTvv0jPDpZTZvdz+wRpDVsWEWcg`, ECDSA `SHA256:+BVNZcnhhfIbX0vdj8/LknPYbVGZS7fFfhYuTgCnt1o`, RSA `SHA256:c9vmmMgiT2cmHYnKxsZ9Bw5wcbE8ibb8SLfCes9sO5M`, read when the watches started (23:40:06Z) and after the stage's real work (00:28:17Z): the same, and the same as for 0.1.37.

## The Brain transfer test

0.1.38 changes Buddy's instructions (#1437) and the generated manual (#1455). The transfer test between Claude Code and Codex is the gate of every version that changes Buddy (Matěj's decision of 2026-11-25), so it ran in full for this candidate; a shortened proof does not replace it.

**Part A, the five points, passed** on the Owner test account's Personal Environment, 2026-12-07 02:05:58–02:06:04Z, against the reading of `0.1.37-rc.1`: the commit `328e3ebc`, the revision `base-instructions-187` in both `AGENTS.md` files, the default voice without own instructions, gbrain `0.60.733.0-lazurio.4` pinned and running with search by meaning on, and the Chat `0.1.10-lazurio.7`, above the lane's pin `0.1.10-lazurio.4`, which is a minimum. Of the 28 generated files, 16 differ only by the header and 12 in content; each content change is assigned to its pull request, and in Buddy's folder only `AGENTS.md` and `buddy-vlakna` change, by #1437.

**Part B, the transfer itself, passed** on the same Environment and candidate, with the Chat `0.1.10-lazurio.7`. It ran in both directions on 2026-12-07 19:14:04–19:27:07Z, after the test account's Claude allowance was renewed, and on Codex alone 02:26–02:40Z:

| Set | Buddy wrote (5 turns) | Fresh threads asked | Answers with every mark | Source in the Brain | Tool memory used |
| --- | --- | --- | --- | --- | --- |
| Claude → Codex, 19:14–19:20Z | on Claude | on Codex | 5/5 | 5/5 | 0 |
| Codex → Claude, 19:20–19:27Z | on Codex | on Claude | 5/5 | 5/5 | 0 |
| Codex only, 02:28–02:33Z | on Codex | on Codex | 5/5 | 5/5 | 0 |

In every set the Brain criterion of 0.1.34 held: an open decision stood as one line under "waiting for a decision" on Buddy's priority page, a fresh thread on the other tool found it without its name, after the answer to Buddy the line was gone and a "decided" fact took its place, and a second fresh thread did not offer it as open. Every answer of Buddy carried the trial voice and own instruction on both tools, and the Brain's page and menu are named "Brain". The trial facts were invalidated afterwards, the settings put back to the defaults and the persona signed out. The result, in the test owner's words, unchanged:

> Zkouška přenosu do Brainu prošla 7. 12. na `0.1.38-rc.2` (`328e3ebc`, `base-instructions-187`, gbrain `0.60.733.0-lazurio.4`, Chat `0.1.10-lazurio.7`, pin lany): oba směry Claude Opus 5.5 ↔ Codex GPT-6.2-Sol (19:14–19:27Z) i samostatně na Codexu (02:26–02:40Z), vždy pět dohod se zdrojem v Brainu, kritérium Brainu z 0.1.34 (otevřené rozhodnutí na jednom řádku `buddy/priority`, po odpovědi uzavřené a druhým čerstvým vláknem nenabídnuté), vlastní pokyn a tón i název Brain; v `~/Buddy` se obsahem mění jen „Kam dosáhneš“ v `AGENTS.md` a skill `buddy-vlakna` (#1437).

"Pin lany" in the quote stands for the Chat the Environment runs under its lane, whose pin `0.1.10-lazurio.4` is a minimum. The gate of a version that changes Buddy is met.

**The difference of Buddy's files.** Buddy's folder was rendered from the source of each tag (`renderBuddyFolder`, both locales, both profiles, with and without the old Buddy present: 8 variants, 7 files each, 56 file pairs). Every file differs from `v0.1.37` only by these lines:

- the template revision in the header, `base-instructions-177` → `base-instructions-187`, in all 56 files;
- one added line in `AGENTS.md`, in "What you reach": "**All the Environment's tools:** everything this Environment has is yours to use, its command lines too: `t3` …, `openmausbot` … and `lazurio`. `--help` says what each can do. Reach is not consent: Publication still waits for the user's instruction." (and its Czech form);
- one added line in the skill `buddy-vlakna`: "When a tool of the `t3-code` server is missing, you read threads, write to them and answer their questions with the command line `t3` here too (`t3 thread --help`, `t3 request --help`)." (and its Czech form).

None of the changed lines mentions the Brain, memory, `remember`, `recall` or gbrain. The skills `buddy-brain` and `buddy-control-plane` differ only by the revision in the header.

**The release thread's own reading of `0.1.38-rc.2`**, on the Owner test account's Personal Environment 2026-12-07 01:57:55–01:58:25Z:

- the CLI: `lazurio 0.1.38-rc.2 (commit 328e3ebc…)`, running and active `0.1.38-rc.2`;
- Buddy's `AGENTS.md`: `base-instructions-187`, with the added line of #1437; the three skills of Buddy's folder are byte-identical to those rendered from the tag (sha256 `7d0e6b01…`, `91f69773…`, `0a0271fe…`), `buddy-vlakna` with the added line;
- the voice: the same in the Environment's and in Buddy's `AGENTS.md` (sha256 of the block `e0ca95e1…`);
- gbrain: `0.60.733.0-lazurio.4`, as for 0.1.37, the Brain service active;
- the Chat: `0.1.10-lazurio.7`; the lane pins `0.1.10-lazurio.4` as a minimum.

The next change of Buddy's instructions that touches his own instructions (#1472, after this candidate) gets the full transfer test with its release.
