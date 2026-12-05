# Ring 0 and the canary stage of v0.1.37, 2026-12-05

**The record of 0.1.37 is `v0.1.37-rc.1` (`e8385e70`):** [`qualification/canary/v0.1.37-rc.1.json`](../../qualification/canary/v0.1.37-rc.1.json), added by the same pull request as this file. Its canary stage ran 2026-12-05 STAGE_START–STAGE_END and is STAGE_RESULT.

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
- **The Owner test account's Personal Environment** (LazurioExampleOrganization/infra#557): PERSONAL_APPLY.

## The stage

STAGE_SECTION

## SSH host keys

- **Work Environment (VM 107):** ED25519 `SHA256:fKlmmVkDzD5IomBmSl/0G5KHFd+JlavaZKbGpUztmuQ`, ECDSA `SHA256:ysBTdTfm7DXJeDJnC0cB/ayMT2+mXEp2RXTf2FFPnuA`, RSA `SHA256:2WW3RQshcAyqIOssEKfOZ3ADbkOdLcfL0iBnmQdlHIo`, read before #556's apply (18:08:58Z) and after it (18:44:56Z): the same, and the same as for 0.1.36.
- **Personal Environment:** HOSTKEY_PERSONAL

## The kit on the Work Environment after the rollout

After #556's END, at 18:45Z, every kit line of the tag that calls `lazurio` ran over `ssh -n` as the Owner test account on its Work Environment and ended 0 (4 runs), and the Integrations command `integrations list --json` ended 0 with valid JSON.

## The Brain transfer test

TRANSFER_SECTION
