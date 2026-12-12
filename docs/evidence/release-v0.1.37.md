# Ring 0 and the canary stage of v0.1.37, 2026-12-05

**The record of 0.1.37 is `v0.1.37-rc.1` (`e8385e70`):** [`qualification/canary/v0.1.37-rc.1.json`](../../qualification/canary/v0.1.37-rc.1.json), added by the same pull request as this file. Its canary stage ran 2026-12-05 19:25:18Z–19:39:36Z and is green.

**This record is not a release.** `main` moved past the candidate before this record, so the final `v0.1.37` is not tagged at this record's merge. It is tagged on a release commit whose parent is that merge and whose tree is `e8385e70`'s outside `qualification/` and `docs/evidence/`; the `qualified` job of `release.yml` refuses any other tree. The tag starts `release.yml`, and its publication waits for the release owner's approval in the `release` environment (`docs/update.md`, "Publishing").

**Why 0.1.37 now.** It carries the fix of a personal Bitwarden connection (#1432, #959) that a person was waiting for. The release owner asked for it the same day. The person gets the fix with the final: the user owns the version on a hosted Machine (`docs/update.md`, "The user owns the version"), so the final reaches them through the Launchpad's update or `lazurio update`, without a pool pin.

## The candidate

- Tag `v0.1.37-rc.1` on `main` `e8385e70`. Against `v0.1.36` it carries:
  - #1432: personal Bitwarden connect sends the CLI's client headers and keeps a sanitized refusal cause (#959);
  - #1412: a personal 0197 pilot switches to its person's own Bitwarden on confirmation;
  - #1410: the Downloads folder beside the Documents;
  - #1367: downloads of the Environment browser reach the person's computer through Files;
  - #1422: the Environment browser's language and time zone;
  - #1427 and #1429: two races of the computers broker (#1240, #1428);
  - #1418 (a test), #1421 (the glossary) and #1420 (the record of 0.1.36).
- `check.yml` on `e8385e70` passed on Linux and macOS on the first attempt (run 47533856988, 15:21:22Z).
- Release run 47535791314: success. The source check passed on the first attempt. The prerelease was published at 15:37:26Z after the release owner's approval.
- linux-x64: sha256 `3e1331d23085a2402f1b25e07f25d335159ccf041a15c7e141c558ccd0297534`, 103 368 160 B. `lazurio.sigstore.json`: sha256 `639052d138205d29f55d1096cdf237dcdacbece2b2d19b40eb0024e998e00405`, 11 839 B. Both match `manifest.json`; `gh attestation verify` bound to `release.yml` at the tag accepts the manifest, the binary and `install.sh`.
- Qualification `qualify.yml` run 47537288818: success, 15:39:38Z. `v0.1.37-rc.1 is qualified: J1 J2 J3 J4 J5 J6 J7 ok on linux-x64, J1 J2 J3 J4 J5 J6 ok on darwin-arm64.`

## The rollout

- **The four tailnet guests** (LazurioExampleOrganization/infra#556): the login server's step of the day held the lane until 18:08:38Z. #555 on the same lane was merged before it, so its Plan was computed again after a merge of `main` and once more against the live state at 18:11:51Z. Merged 18:16:58Z; push run 47552767810 applied 18:17:27–18:44:22Z, `success`, `complete`, `healthy`, `conformant`, 135 checks `pass` and 0 `fail`. The side projection `broker_key_projection` reported `projection-lanes-unreadable`, as for every candidate of 0.1.36; it does not touch the apply or its conformity.
- **The Owner test account's Personal Environment** (LazurioExampleOrganization/infra#557): merged 18:51:26Z, a minute after #558 on the lane of its home Conglomerate Host (18:50:18Z). This lane reads that host's overlay; #558 changed only its private DNS request there, nothing rendered for this Machine's nodes. The operator lane's apply ran from the station under its lock 19:18:31–19:28:47Z and the engine took the committed Plan: `outcome success`, `conformant`, `finished_at` 19:28:42Z. Its exit 2 is success with user acceptance pending: the only checks not passed are `personal-ai-pool-accounts` and `personal-owner-acceptance`, a person's steps, as on every earlier round of this lane.

## The stage

The stage observed every Machine from before the last activation, at 19:17:26Z, until its end. It read the CLI `lazurio recover --json` on all five Machines continuously: the three hosted work Machines through the host's guest agent, as each Machine's own user, and the Owner test account's Work and Personal Environments over their operator paths.

- **The start edge, 19:25:18Z:** the first reading in which the last Machine, the Personal Environment, has `0.1.37-rc.1` running and active, its Launchpad unit active since 19:25:17Z, `recover` healthy with every check `ok` and the Launchpad's health on rc.1. Never a `Started` line alone.
- **The end edge, 19:39:36Z.**
- **Per Machine, CLI `recover` at both edges:**

  | Machine | Kind | At the start edge | At the end edge | Readings between | Not ok |
  | --- | --- | --- | --- | --- | --- |
  | `4cb47f16810a7edb` | work | 19:25:19Z healthy | 19:39:34Z healthy | 338 | 0 |
  | `7d3f2189170e39ea` | work | 19:25:22Z healthy | 19:39:32Z healthy | 144 | 0 |
  | `9289bc065828421b` | work | 19:25:18Z healthy | 19:39:35Z healthy | 145 | 0 |
  | `c04fe553256c9e52` | work | 19:25:20Z healthy | 19:39:30Z healthy | 144 | 0 |
  | `bce5a5489ecd7010` | personal | 19:25:18Z healthy | 19:39:36Z healthy | 280 | 0 |

  The Personal Environment's unit did not restart after the edge (`NRestarts` 0).
- **The steps**, as the Owner test account and a member, each in a clean browser signed in from zero. Every required step passed:

  | Step | Required | Optional not passed |
  | --- | --- | --- |
  | The persona watch, across the activation | 12/12 | none |
  | R1, after the activation | 12/12 | the member's reading of a personal Environment outside Ring 0 (on 0.1.34) |
  | Real work on the Work Environment | passed | none |
  | The kit over a non-interactive SSH session | 8/8 lines exit 0 | none |
  | The account suite | 17/17 | none (one optional step inconclusive: the network failed on the way) |
  | The main path | 19/19 | the marketplace step, for both accounts |
  | Tiles | 12/12 | none |
  | Buddy's window | 12/12 | none |
  | R2, at the end | 12/12 | as in R1 |

  - **Real work:** `lazurio machine folder-refresh` answered `unchanged`. The Launchpad was restarted on purpose; `recover` stayed `healthy` with every check `ok`, and no user unit failed.
  - **The kit:** every kit line of the tag that calls `lazurio` on both of the Owner test account's Environments.
  - **The optional failures** are the same as in 0.1.36's stage. No `recovery` issue was open at the end.

## SSH host keys

- **Work Environment (VM 107):** ED25519 `SHA256:fKlmmVkDzD5IomBmSl/0G5KHFd+JlavaZKbGpUztmuQ`, ECDSA `SHA256:ysBTdTfm7DXJeDJnC0cB/ayMT2+mXEp2RXTf2FFPnuA`, RSA `SHA256:2WW3RQshcAyqIOssEKfOZ3ADbkOdLcfL0iBnmQdlHIo`, read before #556's apply (18:08:58Z) and after it (18:44:56Z): the same, and the same as for 0.1.36.
- **Personal Environment:** ED25519 `SHA256:Ffn631M6m0XMDFxhgTvv0jPDpZTZvdz+wRpDVsWEWcg`, ECDSA `SHA256:+BVNZcnhhfIbX0vdj8/LknPYbVGZS7fFfhYuTgCnt1o`, RSA `SHA256:c9vmmMgiT2cmHYnKxsZ9Bw5wcbE8ibb8SLfCes9sO5M`, read before #557's apply (19:18:28Z) and after the stage (19:32:43Z): the same, and the same as for 0.1.36.

## The kit on the Work Environment after the rollout

After #556's END, at 18:45Z, every kit line of the tag that calls `lazurio` ran over `ssh -n` as the Owner test account on its Work Environment and ended 0 (4 runs), and the Integrations command `integrations list --json` ended 0 with valid JSON.

## The Brain transfer test

0.1.37 changes no Buddy instruction and no Brain path (`src/folder/buddy-gen4.ts` is the same between `v0.1.36` and `v0.1.37-rc.1`); of the generated files it changes only the manual (`src/folder/manual.ts`) and the template revision, so the test's owner kept the shortened form used for 0.1.36: a proof of sameness against `0.1.36-rc.2`. It ran on the Owner test account's Personal Environment after #557's apply, reading 19:43:03–19:43:07Z and the live question 19:43:15–19:47:54Z. The result, in the owner's words, unchanged:

> Zkouška přenosu do Brainu: doklad shody na `0.1.37-rc.1` (`e8385e70`, `base-instructions-177`, gbrain `0.60.733.0-lazurio.4`, Chat `0.1.10-lazurio.6`) proti `0.1.36-rc.2` prošel 5. 12. 19:43–19:48Z: všech pět bodů sedí, 26 z 28 vygenerovaných souborů včetně všech souborů Buddyho se liší jen revizí v hlavičce, obsahem se podle zdroje změnily jen `manual/glossary.md` a `manual/this-machine.md` a živý dotaz Buddymu po applyi odpověděl z Brainu.

In short: the five points match; of the 28 generated files, 26, every file of Buddy among them, differ only by the revision in their header, and only `manual/glossary.md` and `manual/this-machine.md` changed in content, as their source did between the tags; the live question to Buddy after the apply was answered from the Brain.

**On the Chat:** the Personal Environment runs Chat `0.1.10-lazurio.6`, and its lane pins `0.1.10-lazurio.4` as a minimum.

## Sign-in after the round

After the stage, the Owner test account signed in from zero (GitHub and the login server), opened its Personal Environment, its Work Environment and the server's Services Environment with HTTP 200, and signed out: 7/7 required and 4/4 optional steps, 19:41:40–19:42:10Z.
