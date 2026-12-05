# Ring 0 and the canary stage of v0.1.36, 2026-12-04

**The record of 0.1.36 is `v0.1.36-rc.2` (`87d35a32`):** [`qualification/canary/v0.1.36-rc.2.json`](../../qualification/canary/v0.1.36-rc.2.json), added by the same pull request as this file. Its canary stage ran 2026-12-04 10:09:22–10:24:19Z and is green.

**This record is not a release.** `main` moved past the candidate before this record (#1418, a test only), so the final `v0.1.36` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `87d35a32`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**`v0.1.36-rc.1` (`cf1466fa`) gets no final.** It passed qualification J1–J6 and a green canary stage, and still carried a defect a person would meet on the first command: every remote line of the device kit for the agent on the user's computer ended with exit 69 in a real Work Environment. The finding and what changed because of it are below.

## The finding of rc.1: the device kit and a non-interactive SSH session

- **What happened.** The agent on a person's computer runs the kit's lines as `ssh -n ALIAS "<line>"`. SSH runs such a command without a login shell, and a hosted Environment puts `~/.local/bin` (where `lazurio` lives) on PATH only in `~/.profile`. Every kit line therefore failed its first test, `lazurio device version`, and ended with the kit's own exit 69 ("Lazurio here cannot be run").
- **How it was found.** The thread that owns the kit reproduced it on a real Work Environment after the rc.1 stage. The stage's own run on the Owner test account's Work and Personal Environments then showed exit 69 on every line.
- **Why qualification and the stage missed it.** J1–J6 run `lazurio` by its full path or in the runner's own shell. The station that runs the canary stage has its own shell setup, which hid the missing PATH.
- **What changed.**
  - #1414: every remote kit line starts with `. ~/.profile >/dev/null 2>&1;`, a script runs in `bash -lse`, and the kit's text says why (kit revision 3, `base-instructions-171`).
  - #1416 (closes #1415): the qualification journey **J7** on linux-x64. It creates a fresh account from the distribution's stock skeleton, writes the repository's synthetic handover, starts an `sshd` of the job on the loopback, installs the candidate by `install.sh` at the tag, adopts the Folder by `lazurio machine folder-init`, and runs every kit command that calls `lazurio` word for word over `ssh -n -o BatchMode=yes`. Each must end 0 with its answer; a bare `lazurio` without `~/.profile` must end 127, so the account is one that would hide the defect.
  - The canary stage runs the same kit lines on the Owner test account's Work and Personal Environments and requires exit 0 on every line.

## The candidate

- Tag `v0.1.36-rc.2` on `main` `87d35a32`. Against `v0.1.36-rc.1` it carries exactly #1416, #1417 (a test clock independent of the wall clock) and #1414.
- `check.yml` on `87d35a32` passed on Linux and macOS (run 47268590622). `macOS tests (2/2)` passed on its second attempt; the first failed in `tests/update-compiled.test.ts:154` with `attestation-invalid` for a fixture release (the flaky class of #248). The release owner allowed one rerun.
- Release run 47274174553: success, prerelease published 2026-12-04 05:57Z after the release owner's approval. Its source check passed on the second attempt; the first failed in `tests/launchpad-executor.test.ts:533` (#553, a race in the test, fixed on `main` by #1418). The release owner allowed one rerun.
- linux-x64: sha256 `a0bf674b3acea54d7a3acdd0462030bbfba1ee691ff5779c4933d10bf30cbf7f`, 103 331 296 B. `lazurio.sigstore.json`: sha256 `88c49a342b6965aaf1e30d66df1a0af169815e7741ab79f43910bf92bae65d60`, 11 941 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at the tag accepts the manifest, the binary and `install.sh`.
- Qualification `qualify.yml` run 47277670842: success, 05:57:42–05:59:49Z. `v0.1.36-rc.2 is qualified: J1 J2 J3 J4 J5 J6 J7 ok on linux-x64, J1 J2 J3 J4 J5 J6 ok on darwin-arm64.` It was J7's first run on a GitHub runner: the job's `sshd` listened only on `127.0.0.1:2222`, the counter-proof ended 127, and `device context`, both `read` lines, `integrations list --json` and `resume` ended 0.

## The rollout

- **The four tailnet guests** (LazurioExampleOrganization/infra#547): merged 07:32:17Z, push run 47290010084 applied 07:32:53–08:07:10Z, `success`, `complete`, `healthy`, `conformant`, 135 checks `pass` and 0 `fail`. The side projection `broker_key_projection` reported `projection-lanes-unreadable`, as it did for rc.1; it does not touch the apply or its conformity.
- **The Owner test account's Personal Environment** (LazurioExampleOrganization/infra#548): merged 07:55:28Z. The operator lane's apply ran from the station under its lock 10:01:44–10:13:34Z: `outcome success`, `conformant`, `finished_at` 10:13:28Z. Its exit 2 is success with user acceptance pending: the only checks not passed are `personal-ai-pool-accounts` and `personal-owner-acceptance`, a person's steps, as on every earlier round of this lane. A Plan-only cannot run on a merged pull request; the apply itself refuses a Plan that is not current.

## The stage

The stage observed every Machine from before the last activation, at 10:00:41Z, until its end. It read the CLI `lazurio recover --json` on all five Machines continuously: the three hosted work Machines through the host's guest agent, as each Machine's own user, and the Owner test account's Work and Personal Environments over their operator paths.

- **The start edge, 10:09:22Z:** the first reading in which the last Machine, the Personal Environment, has `0.1.36-rc.2` running and active, its Launchpad unit active since 10:09:19Z, `recover` healthy with every check `ok` and the Launchpad's health on rc.2. Never a `Started` line alone.
- **The end edge, 10:24:19Z.**
- **Per Machine, CLI `recover` at both edges:**

  | Machine | Kind | At the start edge | At the end edge | Readings between | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | 10:09:24Z healthy | 10:24:18Z healthy | 354 | 0 |
  | `7d3f2189170e39ea` | work | 10:09:26Z healthy | 10:24:14Z healthy | 148 | 0 |
  | `9289bc065828421b` | work | 10:09:23Z healthy | 10:24:17Z healthy | 149 | 0 |
  | `c04fe553256c9e52` | work | 10:09:24Z healthy | 10:24:18Z healthy | 149 | 0 |
  | `bce5a5489ecd7010` | personal | 10:09:22Z healthy | 10:24:19Z healthy | 273 | 0 |

  The Personal Environment's unit did not restart after the edge (`NRestarts` 0).
- **The steps**, as the Owner test account and a member, each in a clean browser signed in from zero. Every required step passed:

  | Step | Required | Optional not passed |
  | --- | --- | --- |
  | The persona watch, across the activation | 12/12 | none |
  | R1, after the activation | 12/12 | the member's reading of a personal Environment outside Ring 0 (on 0.1.34) |
  | Real work on the Work Environment | passed | none |
  | The kit over a non-interactive SSH session | 8/8 lines exit 0 | none |
  | The account suite | 17/17 | none (one optional step inconclusive) |
  | The main path | 19/19 | the marketplace step, for both accounts |
  | Tiles | 12/12 | none |
  | Buddy's window | 12/12 | none |
  | R2, at the end | 12/12 | as in R1 |

  - **Real work:** `lazurio machine folder-refresh` answered `unchanged`. The Launchpad was restarted on purpose; `recover` stayed `healthy` with every check `ok`, and no user unit failed.
  - **The kit:** every kit line of the tag that calls `lazurio` on both of the Owner test account's Environments.
  - **The optional failures** are the same as in rc.1's stage. No `recovery` issue was open at the end.

**On the Chat:** the Personal Environment runs Chat `0.1.10-lazurio.6`, and its lane pins `0.1.10-lazurio.4` as a minimum.

## SSH host keys

People pin an Environment's SSH host key on their computers, so a release must not change it.

- **Work Environment (VM 107):** ED25519 `SHA256:fKlmmVkDzD5IomBmSl/0G5KHFd+JlavaZKbGpUztmuQ`, ECDSA `SHA256:ysBTdTfm7DXJeDJnC0cB/ayMT2+mXEp2RXTf2FFPnuA`, RSA `SHA256:2WW3RQshcAyqIOssEKfOZ3ADbkOdLcfL0iBnmQdlHIo`, read from `/etc/ssh/ssh_host_*_key.pub` before #547's apply (07:27:20Z) and after it (08:07:59Z): the same. The apply evidence of the six earlier applies of that lane records the same ED25519 key.
- **Personal Environment:** ED25519 `SHA256:Ffn631M6m0XMDFxhgTvv0jPDpZTZvdz+wRpDVsWEWcg`, ECDSA `SHA256:+BVNZcnhhfIbX0vdj8/LknPYbVGZS7fFfhYuTgCnt1o`, RSA `SHA256:c9vmmMgiT2cmHYnKxsZ9Bw5wcbE8ibb8SLfCes9sO5M`, read before #548's apply (10:01:40Z) and after it (10:17:33Z): the same.

## The kit on the Work Environment after the rollout

After #547's END, at 08:08:03–08:08:05Z, every kit line of the tag that calls `lazurio` ran over `ssh -n` as the Owner test account on its Work Environment: `device context` (with `[lazurio device context]`), `read 1 150`, `read 151 300`, `resume` and the Integrations command `integrations list --json` (valid JSON). All ended 0.

## The Brain transfer test

0.1.36 changes no Buddy instruction and no Brain path, only the device kit in `manual/this-machine.md` and the template revision, so the release owner's coordinator kept the shortened form of the test used for rc.1: a proof of sameness against `0.1.35-rc.6`, where the full test passed. Its owner ran it on the Owner test account's Personal Environment after #548's apply, reading 10:15:22–10:16:06Z and the live question 10:34:46–10:39:56Z. The result, in the owner's words, unchanged:

> Zkouška přenosu do Brainu: doklad shody na `0.1.36-rc.2` (`87d35a32`, `base-instructions-171`, gbrain `0.60.733.0-lazurio.4`, Chat `0.1.10-lazurio.6`) proti `0.1.35-rc.6`, kde zkouška prošla. Pět bodů sedí. Z 28 vygenerovaných souborů se 27 liší jen revizí v hlavičce a obsahem se změnil jen `manual/this-machine.md` (oddíl o práci z počítače uživatele). Živý dotaz Buddymu po applyi odpověděl z Brainu. Čteno 4. 12. 10:15–10:40Z.

In short: the five points match; of the 28 generated files, 27 differ only by the revision in their header and only `manual/this-machine.md` changed in content; the live question to Buddy after the apply was answered from the Brain.

## Sign-in after the round

After the stage, the Owner test account signed in from zero (GitHub and the login server), opened its Personal Environment, its Work Environment and the server's Services Environment with HTTP 200, and signed out: 7/7 required and 4/4 optional steps, 10:33:22–10:33:57Z.
