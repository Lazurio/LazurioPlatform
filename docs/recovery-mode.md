# Recovery mode instead of rollback

Status: **shaping, accepted as
[F21](decisions.md#f21--recovery-mode-instead-of-rollback) on 2026-09-28 (root
decision 0166).** Matěj decided Q1, Q2, Q3, Q5, Q6, the last switch-back of H
and one distribution for every hosted Machine; Q4 was decided on his delegation the
same day. Q7 was not put to him and was implemented as recommended (the field is
dropped). The analysis below is kept as written; what is implemented, and what is
not, is the state paragraph of F21.

**Note of 2026-11-01.** Since 2026-11-01 numbered decisions are cited from this
repository's [decision register](decision-register.md), and the rules an agent
follows are the generated Folder's. On that day the citations of the Lazurio Root
that state a rule in force (C.3, E.2 and E.3) were redirected to the register and
the Folder; nothing else in the analysis changed. The Root's
`manual/decision-register.md` lines that A.2 and I list are where those GEN3
records stood on 2026-09-28, and amending them is GEN3 work.

## Recommendation

1. **Remove program rollback.** `lazurio update rollback`, `--auto`,
   `lazurio-rollback.service`, `OnFailure=`, the retained `previous` version,
   `pending.json` and the switch-back after a failed health poll all go. The version
   floor and the high-water mark stay: they refuse a downgrade, never perform one.
2. **Move the point of no return before the switch.** The candidate's self-check also
   runs the Launchpad start sequence on a private socket. A failing candidate is
   refused and nothing changes. After the switch the only direction is forward.
3. **Recovery mode is a state of the running Launchpad.** When it cannot serve its
   normal page for a reason it can name, it does not exit. It serves one page with
   one action: start a repair agent with a prepared assignment and the evidence.
4. **One core, two surfaces, one static fallback.** `lazurio recover` and the
   recovery page call the same use case. When the executable cannot run at all, the
   hosted gateway serves a static page that sends the user to T3 Code.
5. **Every entry into Recovery mode ends on GitHub** as a sanitized issue (root
   decision 0163), repaired or not (Q2, decided 2026-09-28). Each such issue closes
   only with a regression test. The automatic issue goes to the public product
   repository and carries only structured fields after the deterministic gate; the
   journal tail and any free text stay on the Machine until the repair agent attaches
   them after reading them (Q4, decided 2026-09-28 by delegation; E.1, E.3).
6. **Gates force quality.** Journeys on disposable Ubuntu and macOS runners against
   the real release candidate, a canary stage on every hosted Machine of the pilot
   Organization that ends in a recorded smoke test's green light (Q5, decided
   2026-09-28 as 8 hours; changed 2026-10-31, root decision 0166 addendum), and a
   release job that refuses a final tag without them.
7. **Machines follows the same rule** (Q6, decided 2026-09-28): an apply completes or
   does not start, and never returns to an earlier release as a way of repair.
   Defects are repaired by a new release that passes staged rings (G.4, G.5; a
   proposal for a separate Machines decision).

The price: a release that passes every gate and still fails on one Machine leaves
that Machine's Launchpad in Recovery mode until a fixed release. Staged releases keep
the number of such Machines narrow: a defect that passes the gates meets the pilot
Organization first (G.3, G.5). T3 Code, the user's tools, the Folder and the
repositories keep working; none of them depends on the Launchpad process. Matěj
chose this ("No back doors for rollback!").

## Context

Matěj (2026-09-28) wants no rollback safety net: a broken Environment starts
an agent that repairs forward, or delivers the materials for a fix to GitHub. Earlier
(2026-09-27): Lazurio is a thin wrapper over repositories where Git holds history.
The trigger: the Platform-written Launchpad unit restarts `on-failure` within a start
limit that ends `failed` and starts the rollback unit (`src/update/install.ts:86-99`),
while the resident Launchpad on hosted Machines must "always run" and never end
`failed` (Machines `workloads/workspace-vm/README.md:862-873`, Matěj 2026-09-27).

A fact that shapes the migration: the Machines role installs the Platform **without**
`--service` (Machines `workloads/workspace-vm/README.md:449-451`), so no hosted
Machine has the Platform's units; its Launchpad unit is the resident one
(`workloads/workspace-vm/resident-services.mjs:48-80`). Platform units exist only where
someone ran `install --service systemd-user` (`install.sh:4`): qualification VMs and
Linux workstations. The `previous` version exists on every Machine that received an
offline update or a `lazurio update`.

## A. Inventory of rollback in the product today

"Rollback" below means what Matěj rejects: returning to an earlier version or
state as a way of repair. Each row gets one disposition.

### A.1 Code

| # | What | Where | Rollback? | Disposition |
| --- | --- | --- | --- | --- |
| 1 | `lazurio update rollback`: switch to `previous` after its self-check, raising the high-water mark to the version it leaves | `src/update/update.ts:373-416`, CLI `src/update/cli.ts:392-405` | Yes, the explicit form | **Remove** |
| 2 | `lazurio update rollback --auto`: undo a switched, uncommitted activation | `src/update/update.ts:418-427`, `src/update/activation.ts:172-193` | Yes, automatic | **Remove** |
| 3 | `lazurio-rollback.service`, static, runs `previous/lazurio update rollback --auto` | `src/update/install.ts:111-130`, unit name `src/update/service-control.ts:14` | Yes | **Remove**; migration deletes the file (H) |
| 4 | `OnFailure=lazurio-rollback.service`, `StartLimitIntervalSec=60`, `StartLimitBurst=5`, `Restart=on-failure` in the Launchpad unit | `src/update/install.ts:86-99` | The trigger of 3 | **Replace** by the unit in F |
| 5 | Switch-back when the restarted Launchpad does not report the new version within 30 s | `src/update/activation.ts:132-143`, `undo` at `:88-103`, deadline `src/update/service-control.ts:243` | Yes: the new version ran and was observable | **Replace** by the pre-switch probe (F) and Recovery mode after the switch (Q1, decided 2026-09-28) |
| 6 | `reconcilePending`: a mutating command asks the service once and undoes anything unhealthy | `src/update/activation.ts:154-170` | Yes, in its undo branch | **Remove** with the marker; a migration reader handles markers left by v0.1.x (H) |
| 7 | `reconcileAsLaunchpad` and the 15 s commit delay "so a version that dies sooner must reach `OnFailure=lazurio-rollback.service` uncommitted" | `src/update/activation.ts:195-216`, `src/launchpad/server.ts:38`, `:494-507` | Exists only to serve 2 and 3 | **Remove** |
| 8 | `update/pending.json` and its reconcile table | `src/update/layout.ts:182-257` | Exists only for undo | **Remove** (migration reader keeps one release) |
| 9 | `previous` link, `setPrevious`, `readPrevious`, "`previous` is the rollback target" | `src/update/layout.ts:32`, `:79-81`, `:113-116` | Yes: the retained target | **Remove** |
| 10 | Prune keeps "the active and the previous version" | `src/update/layout.ts:125-136` | Retention for rollback | **Replace**: keep only the active version |
| 11 | `rollbackTarget`, error code `rollback-unavailable` | `src/update/activation.ts:218-231`, `src/update/errors.ts:22` | Yes | **Remove** |
| 12 | `previous` in `update status` (JSON and text) and in the self-check report | `src/update/update.ts:435`, `:484`, `src/update/cli.ts:375`, `src/update/self-check.ts:38`, `:58` | Reports 9 | **Remove**. Old updaters only require `report.base` to exist (`src/update/self-check.ts:199`), and the Machines role reads `active` and `highWater`, not `previous` (Machines `ansible/roles/workspace_platform/tasks/install.yml:146-148`) |
| 13 | "Equal to the high-water mark but not active is the retry after a rollback" | `src/update/update.ts:183-186` | Its reason goes; the rule stays | **Keep**: installations rolled back under v0.1.x sit below their mark and must be able to return to it; reword the comment |
| 14 | Version floor = max(active, high-water); every network path and `install` refuse below it | `src/update/layout.ts:144-180`, `src/update/update.ts:132-142`, `src/update/install.ts:252-257`, `:295-302` | No: it refuses a downgrade | **Keep**. It is the one rule that makes "no way back" hold even against a stale pin or an exact tag |
| 15 | A candidate that fails its self-check is removed; nothing was switched | `src/update/update.ts:324-334`, `src/update/stage.ts:76-100`, `src/update/install.ts:304-314` | No: nothing was ever active | **Keep** |
| 16 | A storage failure while writing `previous`/marker/selector puts the selector back if it moved, before any restart | `src/update/activation.ts:123-130` | Atomicity of one step | **Keep** the principle; the path disappears because the switch becomes a single rename (F) |
| 17 | Scratch directory removed at the end of every attempt | `src/update/update.ts:296-299`, `:335-337` | No | **Keep** |
| 18 | Folder transactions: prepare, apply in a fixed rename order, finalize; resume completes a recognized attempt; retire abandons only a pre-activation attempt and retains every file | `src/folder/apply-preparation.ts:28-116`, `src/folder/update-profile.ts:17-25`, `src/folder/retire-preparation.ts:27-29` | No. `before.json` is a comparison snapshot, never a restore source; no code writes it back (`src/folder/apply-preparation.ts:139-202`) | **Keep**: forward completion, the model this document extends to the product |
| 19 | A Folder rendered by a newer template revision is refused (`template-upgrade-required`), never re-rendered older | `docs/machine-handover.md:196-198` | No: refuses a downgrade | **Keep** |
| 20 | Curated tool install: a placed binary that does not answer `--version` is removed when this attempt created or replaced it; an entry it did not change stays | `src/tools/install.ts:549-558` | No: nothing earlier is restored | **Keep**; slice 7 moves the probe before the rename for release archives (B, case 5) |
| 21 | The resident T3/runtime release tree of Machines restores "the selected previous tree after failed template activation" | Machines `workloads/workspace-vm/native-release.py:146-192` | Yes, but Machines', not the Platform's | **Remove** in Machines, by a separate Machines decision (Q6, decided 2026-09-28; G.4) |

### A.2 Texts that promise or rely on rollback

| Text | Where | Disposition |
| --- | --- | --- |
| CLI help: "static lazurio-rollback.service its OnFailure= starts", "otherwise the previous version is selected again", `update rollback [--auto]` | `src/update/cli.ts:59-61`, `:64-66`, `:76-81`, `:315` | Rewrite with the new flow; add `recover` |
| Generated manual, hosted "Updates on this Machine": "`lazurio update rollback` returns to the previous version after a failed update" | `src/folder/manual.ts:726-727` | Replace by a "Recovery mode" section (D); template revision `base-instructions-10` |
| Generated manual, workstation "Product update": the rollback line, and "`activation-failed` (…; it was undone)", "`rollback-unavailable`", "which the next `lazurio update` or `lazurio update rollback` undoes" | `src/folder/manual.ts:768-769`, `:779-780` | Same |
| Update contract: exceptions needing the user's intervention, invariants, exact version, state table, activation, reconcile table, rollback paragraph, error list, evidence list | `docs/update.md:24-26`, `:54-60`, `:137-140`, `:184-189`, `:239-250`, `:257-299`, `:344`, `:381-383` | Rewrite (slice 1) |
| Release cycle: "rolls back", "An explicit rollback selects the retained previous version", "Rollback is permitted only with…", native qualification list | `docs/release-cycle.md:3`, `:33-35`, `:43-45`, `:142-146` | Rewrite; G adds the gates |
| Migration and recovery: "Product upgrade and profile rollback", rollback support checked before activation, "Before a program rollback below that release…", "Profile rollback is a new checked activation" | `docs/migration-and-recovery.md:220`, `:434-438`, `:448-449`, `:457-458` | Rename and reword; profile "rollback" is a forward change to earlier choices and stays as such |
| Architecture: boundary 1 owns "rollback", "retained rollback version" | `ARCHITECTURE.md:148`, `:180` | Reword to "activation and Recovery mode", "the active version" |
| Acceptance: "Activation, rollback and the Launchpad update pill"; F13 acceptance lists "two retained versions"; the Rollback row | `docs/acceptance.md:30`, `:72`, `:141` | Reword; the Rollback row becomes a "Forward repair" row |
| Decisions F4 ("Program rollback and data recovery are separate", "rollback retention"), F17 (Platform "with its own floor and rollback"; addendum point 3; manual line), F18 and F19 forward-migration boundaries | `docs/decisions.md:235`, `:274`, `:957`, `:1028-1029`, `:1067-1072`, `:1156-1175`, `:1264-1266` | Amended by F21 (I) |
| Machine handover: "After `lazurio update rollback` this is the expected readback"; "never run `lazurio update` or `lazurio update rollback`" | `docs/machine-handover.md:198-202`, `:339` | Reword; the second row loses its rollback half |
| Qualification script: journeys 4 and 6 test the rollback unit and explicit rollback | `scripts/qualify-update-linux.sh:38`, `:177-187`, `:224-226` | Replace by the journeys in G |
| Tests that assert rollback behaviour | `tests/update-reconcile.test.ts` (rows 1-3 and the rollback unit, e.g. `:160`, `:175`), `tests/update-journey.test.ts`, `tests/update-install.test.ts`, `tests/update-cli.test.ts`, `tests/update-compiled.test.ts`, `tests/update-pill.test.ts`, `tests/folder-manual.test.ts` and its snapshot | Replaced by the Recovery-mode tests of the same slice; deleted tests are listed in the PR |
| Machines role texts: "kept the version it left as `previous` (`lazurio update rollback`)", "or its owner rolled back", "exactly the high-water version re-activates it after a rollback" | Machines `workloads/workspace-vm/README.md:455-471`, `ansible/roles/workspace_platform/tasks/install.yml:13`, `:101`, `:127-130`, `tasks/main.yml:212-213` | Machines PR after F21 (H) |
| Root decision 0161: the Platform "s vlastním floorem a rollbackem, F13" | root `manual/decision-register.md:97` | Root PR (I) |

## B. The boundary: atomicity is not rollback

**The rule.** The product may, automatically: never leave a half-written state
(write beside, then one atomic rename; remove what an attempt placed before anything
used it); refuse before it changes anything (verify, self-check, probe, then switch);
never go below the version floor. The product must not, automatically or on request,
return to an earlier version, executable or state **after the new one became
observable**, that is, once a CLI invocation, a restarted Launchpad or a user could
run it and it could write. Before that point cleanup is atomicity; after it the only
direction is forward: complete, repair, or a newer release. A downgrade refusal
(row 14) is the mirror image: it keeps "no way back" true when a stale pin asks.

Tested against five cases from A:

1. **Candidate fails its self-check (row 15).** Placed under `versions/<v>`, never
   named by the selector, so nothing could run it. Removing it is atomicity. Allowed.
2. **Restarted Launchpad unhealthy within 30 s (row 5).** The selector named the new
   version, the unit ran it, and for up to 30 s it could write (a Folder lock,
   preferences through the page). Switching back is rollback. Not allowed; replaced
   by the probe before the switch and Recovery mode after it (Q1, decided
   2026-09-28).
3. **Folder transaction interrupted after two of five renames (row 18).** Resume
   completes it forward; retire applies only before activation and deletes nothing.
   Nothing earlier is restored. Allowed, and the pattern the product adopts.
4. **Storage failure while replacing the selector (row 16).** The rename is one system
   call: old or new link, never neither. Without `previous` and the marker no
   multi-step window is left to undo. Allowed, and simpler.
5. **Curated tool whose placed binary does not run (row 20).** It was on PATH for a
   moment, but removing it restores nothing earlier: the flow installs only when no
   working tool exists (`src/tools/install.ts:515-538`), and a replaced entry is not
   brought back. Cleanup of a failed placement, allowed; slice 7 moves the probe
   before the rename for release archives so the rule holds literally. Official
   installer scripts write their own home and stay their own atomicity.

## C. Recovery mode: the design

### C.1 When the product is broken

"Broken" means the product cannot serve its normal Launchpad page, or cannot update
itself forward. Five checks, each with an owner and a moment:

| Id | Check | Who runs it | When | Outcome |
| --- | --- | --- | --- | --- |
| R1 `start-refused` | The Launchpad start sequence fails on a condition the executable can name: Folder state unreadable by this version (unknown key, unknown schema), Folder lock or pending transaction, invalid hosted entry, missing bundled asset (today these throw out of `src/launchpad/server.ts:126-132` and the process exits) | The Launchpad itself | Every start | Serve Recovery mode instead of exiting |
| R2 `update-state-invalid` | `readUpdateState` answers `state-invalid` (`src/update/layout.ts:141-142`, `:238-241`) | Launchpad at start, `update`, `update status`, `recover` | Every read | Normal page stays; the update pill's only action becomes "Start a repair agent" with the same prompt (it offers no action today, `docs/update.md:312`) |
| R3 `activation-unhealthy` | After the switch, the restarted Launchpad does not report the new version in normal mode within the deadline | The updater (`lazurio update`, `install`) | Once per activation | Result `activation-unhealthy`; the Machine is in Recovery mode (R1 or R4 explains why) |
| R4 `launchpad-not-running` | The executable cannot run or crashes before it can serve (exec failure, crash at import, native fault) | systemd (restart counter), the hosted gateway (upstream refused), `lazurio recover` when the CLI still runs | Continuously | Hosted: the gateway's static page. Workstation: `lazurio launchpad` and `recover` report it |
| R5 `self-check-failed` | The **active** executable fails its own `self-check` against the base and Folder | `lazurio recover` | On demand | Evidence for the agent |

The health socket (`src/launchpad/server.ts:44-58`) answers `{version}` only in normal
mode. In Recovery mode it answers `503 {mode: "recovery", check}`. This matters for
compatibility: a v0.1.x updater treats anything but `{version}` as unhealthy
(`src/update/service-control.ts:190-203`), so a new release that starts in Recovery
mode is never committed by an old updater.

Hosted admission in Recovery mode: the entry normally comes from the Folder
(`src/launchpad/server.ts:137`). When the Folder is what failed, the recovery page
reads the entry from the Machine handover that the Folder copy was derived from; when
neither is readable it binds loopback only and serves nothing through the gateway.
The page is never served without the gateway's admission.

### C.2 Three variants

| | 1. Launchpad mode | 2. Separate recovery program or unit | 3. CLI only |
| --- | --- | --- | --- |
| What serves | The product executable, a minimal server path that needs no Folder | A tiny static server in its own unit, or the gateway serving a static page | Nothing; `lazurio recover` prints prompt and bundle |
| Depends on | The executable starting (R1, R2, R3 covered; R4 not) | Variant 2a: a second program and runtime that must not share the product's faults, i.e. not the product binary. Variant 2b: the gateway (Caddy + oauth2-proxy), already present on hosted Machines | The executable running as CLI, and someone at a shell or in an agent chat |
| User on a hosted Machine | Opens the usual Launchpad URL and sees the recovery page | 2a: a second port behind the gateway; 2b: the usual URL answers the static page when the Launchpad upstream is down | Must already be in T3 Code and know to ask |
| User on a workstation | `lazurio launchpad` prints the recovery URL | 2a: a second supervised process on macOS, which the product does not have; 2b: no gateway | The agent that started the Launchpad reads the result |
| Build cost | Medium: a recovery server path, page, health semantics, the `recover` use case | 2a: high and against the contract ("Do not create … a second app supervisor", `AGENTS.md`); 2b: low, but in Machines | Low |
| Test cost | Unit tests per R-check plus a native drill under the unit | 2a: a second artifact to qualify per target; 2b: one gateway test | Unit tests |
| "Only start an agent" | Yes: the page has one action | 2b: yes, a static link to T3 Code and a fixed prompt | Yes, but the user does not see it |

**Recommended: 1 + 3 on one core, 2b as the hosted fallback.** The use case
`collectRecovery` returns the failed check, the bundle and the prompt; `lazurio
recover [--json | --prompt | --issue-body | --attachment]` prints it and the Launchpad in Recovery
mode renders it. For R4 the gateway's static page says: "The Lazurio Launchpad on
this Machine is not running. Open T3 Code and start a chat with: *The Lazurio
Launchpad is down. Follow `manual/troubleshooting.md`, section Recovery mode, in the
Lazurio Folder.*" The manual was rendered earlier and is plain files, so it is there
exactly when the product is not. Variant 2a is rejected: its own runtime,
distribution and qualification, and the second supervisor the contract forbids.

### C.3 The page and the one action

The page shows the failed check in plain words, when it was detected, the sanitized
bundle ("this is what can leave this Machine") and one button. No Settings, Tools,
update pill or applications. Applications owned by the OS service manager keep
running (F8); hosted applications that are the Launchpad's children start again on
the next Open after repair. "Start a repair agent":

- **Hosted (T3 Code).** First slice: copy the prompt and open T3 Code in a new tab,
  the pattern of the Tools section (`src/launchpad/messages.ts:333`). T3 Code has no
  released way to start a thread with a prompt; `t3 thread start <project> <prompt>`
  is an open upstream pull request
  ([pingdotgg/t3code#12504](https://github.com/pingdotgg/t3code/pull/12504),
  [#13576](https://github.com/pingdotgg/t3code/pull/13576)). Once the `Lazurio/t3code`
  fork carries it, the button opens the new thread directly (slice 7).
- **Workstation.** The same copy action into the user's agent app. Codex
  and Claude Code accept an initial prompt (`codex "<prompt>"`, `claude "<prompt>"`),
  but the product does not ask a user to open a terminal (the Folder's
  `manual/working-here.md`, Safe habits).
  Copying the prompt is enough for now (Q3, decided 2026-09-28); revisit when T3 Code
  can start a thread from outside.

## D. The repair agent's assignment

The prompt follows the shape of `toolPrompt` (`src/tools/catalog.ts:435-468`): task,
first read the real state, the mandate, the target state, what never happens, and the
stop rule. It exists in `cs` and `en`; the English text:

> **Task:** Lazurio on this Machine is in Recovery mode (check `<id>`, detected
> `<time>`). Repair it forward. When you cannot, file everything needed for a fixed
> release as a GitHub Issue.
>
> **Evidence** collected and sanitized by Lazurio: `<bundle>`.
>
> 1. Read the current state yourself: `lazurio recover --json`. If `lazurio` does not
>    run, follow `manual/troubleshooting.md`, section "Recovery mode", in the Lazurio
>    Folder: it lists what to collect by hand.
> 2. Name the cause to the user in two sentences before you change anything.
> 3. **On your own you may:** run read-only commands; `lazurio update` to a release
>    newer than the active one; `lazurio install --service systemd-user --folder
>    <Folder>` to converge the units; `lazurio folder-resume` or `profile-resume` to
>    finish an interrupted Folder change; restart `lazurio-launchpad.service`.
> 4. **Only on the user's explicit instruction in this chat:** deleting, moving or
>    editing files in the Folder, `organizations/`, `personalspace/` or the install
>    base; retiring an interrupted Folder change; changes of tools, sign-ins or keys;
>    `sudo`.
> 5. **Never:** install a version below the active one or the high-water mark; copy an
>    older executable anywhere; edit `bin/lazurio` or `update/high-water` by hand;
>    delete update state to get past `state-invalid`; print a secret.
> 6. **Success is proven:** `lazurio recover --json` answers `healthy` and the
>    Launchpad page loads normally. Tell the user what was wrong and what you
>    changed.
> 7. **Record it on GitHub either way.** Search the issues of `Lazurio/LazurioPlatform`
>    for `<fingerprint>`. An open match gets a comment with
>    `lazurio recover --issue-body`; otherwise create an issue with it. That body
>    carries only structured fields and has passed Lazurio's deterministic gate; show
>    the user exactly what you sent. The journal tail and any other free text
>    (`lazurio recover --attachment`) stay on this Machine: attach them as a comment
>    only when the fix needs them, after you have read them and the same gate has
>    passed them; when you are not sure they are public-safe, do not attach them. If
>    the gate refuses the body, do not send it: hand it to the user. Without a
>    GitHub sign-in or network, give the user the prepared body and its link.
> 8. If no release repairs it, tell the user that the Launchpad stays in Recovery
>    mode until a fixed release, and that T3 Code, the tools and the repositories are
>    not affected. Stop there; work around nothing.

The manual lets an agent run `lazurio update` only when the user asks
(`src/folder/manual.ts:714-715`); pressing "Start a repair agent" is that request,
bounded to moving forward. An issue follows even a successful local repair because a
state the product could not handle, whoever caused it, is a missing test (Q2, decided
2026-09-28: "otherwise the repair never becomes a test").

Step 7 follows Q4, decided on Matěj's delegation on 2026-09-28 (E.3): the
automatic issue is structured only; free text leaves the Machine only as the agent's
attachment after reading, and the user does not confirm.

## E. The evidence bundle for GitHub

### E.1 Contents

The bundle is a structured document (`lazurio.recovery.v1`) of enumerated fields plus
one bounded free-text tail. Structure first: an enumerated field cannot leak what it
does not contain. It has two tiers (Q4, E.3):

- **Tier 1, the automatic structured body** (`lazurio recover --issue-body`): only
  fields whose values are versions, digests, target and platform names, ids of failed
  checks and error codes, unit states and counters, Folder and template revisions,
  and timestamps. `context` carries enumerated stage and reason ids, never a message
  string. This is what the agent files without asking.
- **Tier 2, attached free text** (`lazurio recover --attachment`): the journal tail
  and any error message or other free text. It stays in the local bundle
  (`<base>/recovery/<timestamp>.json`, owner-only) and reaches the issue only as a
  comment the repair agent attaches after reading it under the sanitizer.

The deterministic gate of E.2 is the hard rule for both tiers: tier 1 must validate
against the closed schema and pass the residual check; tier 2 passes the sanitizer and
the residual check before the agent may attach it.

| Field | Source | Tier |
| --- | --- | --- |
| `check`, `code`, `context` | The failed R-check and its stable error code | 1 |
| `product` | `version`, `commit`, `target`, `fixture` of the running and of the active executable (`self-check`) | 1 |
| `platform` | OS, kernel release, architecture, systemd version (Linux), Bun version embedded | 1 |
| `install` | `active`, `highWater`, `stateInvalid` (path relative to the base), the list of installed versions, whether a legacy `previous` or marker exists | 1 |
| `unit` | `LoadState`, `ActiveState`, `SubState`, `Result`, `NRestarts`, `ExecMainStatus` of `lazurio-launchpad.service`; the last `lazurio-update` failure code (`src/update/service-control.ts:145-187`) | 1 |
| `folder` | Preset kind (`local`, `hosted-personal`, organization presets), recorded and product template revision, preference and manifest schema versions, whether a transaction is pending and its phase | 1 |
| `lastCheck` | `latest`, `checkedAt` | 1 |
| `journal` | Last lines of the Launchpad unit's journal for the failing invocation, sanitized (E.2) | 2 |

Never collected: the Folder's files, `organizations/` entries by name, preferences
contents, the handover, environment variables, tool sign-in state, anything under
`personalspace/`.

### E.2 Sanitization

`src/tools/redact.ts` withholds whole lines that look like credentials (`:6-17`),
strips control characters (`:23-37`) and bounds a tail to 12 lines and 1200
characters (`:19-20`, `:45-54`). It is reused unchanged for secrets. For a public
issue it lacks:

1. **Identifier substitution.** Known exact values of the Machine are replaced before
   any pattern runs: `$HOME` → `~`, user name → `<user>`, hostname → `<host>`, each
   name under `organizations/` → `<org-n>`, repository names → `<repo-n>`, the
   handover's Machine and Organization labels, the GitHub login → `<login>`. Then
   patterns: `*.lazurio.io` hostnames, IP addresses (tailnet `100.64.0.0/10`
   included), e-mail addresses, absolute paths outside the product's layout.
2. **Digest tolerance.** "Long runs of key material" (`redact.ts:14`) withholds every
   line carrying a commit or SHA-256, most of a useful journal. Digests belong in the
   structured fields; in the tail, a run equal to a known product commit or artifact
   digest is kept.
3. **A residual check that fails closed.** If any known private value survives,
   `--issue-body` (or `--attachment`) refuses and the agent hands the body to the user
   (decision 0163; the Folder's `manual/working-here.md`, Open questions).
4. **Journal-sized bounds.** 80 lines and 8 KB for the tail; the body under 6 KB so it
   fits a prefilled issue link.

A test plants canaries (tokens of each shape, a user name, a hostname, Organization
names, a tailnet address, an e-mail) in every source and asserts none reaches the
body; it is also part of J6.

### E.3 Who approves, what leaves the Machine (Q4, decided)

Decision 0163 ([decision register](decision-register.md)) lets the agent file an
issue after a duplicate check and sanitization without asking (the Folder's
`manual/working-here.md`, Open questions). The user sees what leaves: the page shows the
exact sanitized bundle, and the agent shows the body in the chat in the turn it sends
it. Closing and prioritizing stay with the user. The product's public repository
is `Lazurio/LazurioPlatform` (Issues enabled); the Folder's routing names it for
Lazurio itself (`manual/lazurio.md`, Who is responsible for what), and the GEN3
Root's routing table (`manual/github-issues.md:16`) does not yet.

**Decision, 2026-09-28, taken on Matěj's delegation: variant (a), narrowed.**
The automatic issue goes to the public product repository and carries only the
structured, non-free-text fields of tier 1 (E.1): versions, target, platform, the ids
of failed checks, unit state, Folder and template revisions, after the deterministic
gate. The journal tail and any free text never leave the Machine automatically: they
stay in the local recovery bundle and reach the issue only when the repair agent
attaches them after reading them under the sanitizer (tier 2). The deterministic gate
is the hard rule for both tiers. The user does not confirm and sees the exact body
that left the Machine. No new intake service is built; the private intake (c) is the
fallback, revisited only if the structured issues prove insufficient for fixes.

Why this narrowing: free text is where a sanitizer can miss something, and over
enumerated fields the gate can prove what it lets through. The automatic path
therefore contains nothing the gate cannot prove, and what is left to judgement (tier
2) goes through the reading of an agent that knows the fault. Its costs: the automatic
issue says less, so some fixes will need the agent's attachment or a reproduction
from the structured facts; an attached tail that passes the gate and the reading
still reaches everyone if both miss something; a Team Environment still has only the
prefilled link (E.5).

**What was considered.** Matěj had not decided whether the user confirms
before an issue leaves the Machine; he suggested "some internal agent pass that goes
through it before it is published" and asked for a recommendation. Three variants were
compared; the table describes (a) as first proposed, with the free-text tail in the
automatic body.

- **(a) Direct public issue.** After the deterministic gate of E.2 and the agent's
  reading, the agent files into `Lazurio/LazurioPlatform`. (The earlier
  recommendation.)
- **(b) Direct public issue, confirmed.** As (a), and the user confirms the body
  in the chat or on the page before it is sent.
- **(c) Private intake, now the fallback.** The Machine never files into the public repository. It
  submits the body to a private intake of the product's maintainers: a private intake
  repository behind a small intake endpoint (or a channel like GitHub's private
  vulnerability reporting). A maintainer-side agent pass reads each intake issue,
  runs the deterministic gate once more and reads it for private content, reproduces
  or classifies the fault, and only then writes the public issue in its own words with
  the sanitized facts, the fingerprint and the link to the regression test. The
  user sees the exact body that left the Machine.

| | (a) Direct public | (b) Direct public, confirmed | (c) Private intake |
|---|---|---|---|
| What can leak, to whom | Whatever the gate and the agent's reading miss reaches everyone, at once and for good: a public issue is indexed and mirrored, its edit history stays visible, and only a repository admin can delete it | The same as (a), less what the user recognizes. Users rarely recognize a leaked path, hostname or Organization name, because it looks normal to them | Whatever the Machine's gate misses reaches the maintainers only. The public text is written by a maintainer-side agent from facts after a second deterministic pass and a reading, not pasted. The residue maintainers see must be covered by the product's statement to users, and the intake needs a retention rule |
| Cost to the user | None | One read and one confirmation per entry into Recovery mode; with no user present, nothing is filed, which weakens Q2 and 0163's "without asking" | None. The public issue appears only after the maintainer pass (hours or days); until then the user has the intake receipt |
| What must exist | The public repository (exists). Personal or Work Environment: the user's `gh` sign-in can open an issue in any public repository. Team Environment: the Organization's bot is a GitHub App whose installation token reaches only the repositories of its own installation, so it cannot file into another organization's repository; the prefilled link of E.5 stays its path (**unverified** against the broker) | As (a), plus a confirmation step on the page and in the prompt | A private intake repository in the maintainers' organization; an intake endpoint that validates `lazurio.recovery.v1`, bounds size and rate, re-runs the gate, and files with a GitHub App installation token restricted to that one repository with Issues write, which never leaves the endpoint; the maintainer-side agent pass with its own instructions; the root routing row. The Machine needs no GitHub right at all, so Personal, Work and Team Environments and a Machine without a sign-in use the same path |
| Duplicates | The agent searches the public issues for `rf-<fingerprint>` (E.4) | The same | The Machine searches the public issues for the fingerprint and still submits (every entry is recorded, Q2); the endpoint or the maintainer pass groups intake issues by fingerprint, one intake issue per fault with occurrences as comments; a public issue exists once per fault |

Why (c) is not a direct write from the Machine: GitHub lets a user open an issue in
a private repository only with at least read access, and read access shows every
other user's intake issue, so granting it to users would leak between them.
A Team bot's installation token reaches only its own installation; installing the
same App on the maintainers' organization and handing such a token to a Machine would
again show the whole intake to every admitted member. The token must therefore stay
in a service, and the service is the intake endpoint. Whether the "Lazurio for
GitHub" broker, which already runs as a service with a GitHub App, can host it is
**unverified**. GitHub's private vulnerability reporting accepts a private report
from any signed-in user on a public repository and shows it only to the reporter and
the maintainers; it could serve Personal and Work Environments before an endpoint
exists, but it is meant for vulnerabilities, fills the security advisory list, and
whether an App installation token may submit one is **unverified**.

The shaping had recommended (c), with the deterministic gate kept on the Machine as
the first layer: two independent gates and a reader between a Machine and the public.
Its costs decided against it for now: an endpoint, a private repository and a
scheduled agent pass to build and operate, contrary to the wish for a thin product; a
latency before the public issue exists; maintainers who see the residue the first
gate missed; and the volume of Q2, since locally repaired entries are recorded as
well. The narrowed (a) takes the free text out of the automatic path instead. If (c)
is revisited, the paragraph above says what it needs.

### E.4 Duplicates

The fingerprint is 12 hex characters of SHA-256 over `check`, `code`,
`context.stage`/`context.reason` and `target`, without the version, so one fault meets
its issue across releases. The title ends in `[rf-<fingerprint>]`; the agent searches
`--state all`. An open match gets a comment; a closed match is a regression and gets a
new issue linking it. The occurrence comment is a tier-1 body as well (version,
platform, unit state); a tier-2 attachment is a separate comment by the agent.

### E.5 No GitHub sign-in, no network

- **No sign-in** (always so on a Team Environment, `docs/decisions.md:832-836`):
  `recover` prints a prefilled link
  `https://github.com/Lazurio/LazurioPlatform/issues/new?title=…&body=…` for the
  user's own browser, and the body as text. The link carries the tier-1 body
  only; tier-2 free text is never put into a link. (The Team bot cannot file into
  another organization's repository, E.3; **unverified** against the broker.)
- **No network:** no agent runs either. The page shows the bundle to copy and
  `recover` writes it to `<base>/recovery/<timestamp>.json` (owner-only) for the next
  agent. Nothing retries in the background.

## F. How the unit behaves without rollback

### F.1 The unit

```ini
# Written by `lazurio install`; rewritten by it, so edit a drop-in instead.
[Unit]
Description=Lazurio Launchpad
StartLimitIntervalSec=10
StartLimitBurst=5

[Service]
ExecStart=<base>/bin/lazurio launchpad --base <base> --folder <Folder>
Restart=always
RestartSec=5

[Install]
WantedBy=default.target

[X-Lazurio]
Folder=<Folder>
```

This is the resident unit's supervision, taken over on purpose (Machines
`workloads/workspace-vm/README.md:862-873`, `resident-services.mjs:61-80`): restart
after every exit; the start limit pinned in `[Unit]` against a manager-wide override;
5 s restarts never reach 5 starts in 10 s, so the unit never ends `failed` (systemd
stops automatic restarts once the limit is hit, `systemd.service(5)`). When F15 makes
the Platform Launchpad the hosted one, both units have the same shape. No
`OnFailure=`, so `RestartMode=` (systemd 254) is not needed either.

### F.2 "The Launchpad must always run"

Recovery mode is a running Launchpad serving a different page, never a stopped one
(R1, R3). Only R4, an executable that cannot run, leaves nothing serving; the unit
keeps retrying every 5 s, picks up a fixed release on the next restart, and the
gateway's static page stands in.

### F.3 Activation without undo

`lazurio update` (and the offline update of `install`), under the lock:

1. Check, download, verify, place into `versions/<v>/` (unchanged).
2. **Refuse before changing anything.** `self-check --launchpad`: the candidate runs
   the Launchpad start sequence against the real base and Folder **read-only** (no
   lock write, as the self-check already reads, `src/update/self-check.ts:59-69`),
   binds a private temporary socket, answers its own health once and exits. A failure
   removes the candidate. R1 faults of a new version now surface before the switch.
3. **Switch** `bin/lazurio` by one rename: the commit. Then raise the high-water
   mark; a crash in between leaves the mark below the active version, which the floor
   already handles (`src/update/layout.ts:175-180`).
4. Prune every version except the active one. A running old Launchpad keeps its
   unlinked executable open (POSIX); Windows is unsupported (`docs/update.md:366-369`).
5. Supervised: restart the unit, poll health for at most 30 s. Healthy in normal mode
   → `updated`. Anything else → `activation-unhealthy`, exit 1, pointing to
   `recover`; the Launchpad is in Recovery mode (R1) or not running (R4). Nothing is
   switched back. Unsupervised: `updated` with `restartRequired`, as today.

What the probe cannot catch lands in Recovery mode: a conflict on the real port, a
difference between the updater's and the unit's environment, a crash after minutes of
use. The gates in G exist for exactly these.

## G. What forces quality instead

### G.1 What exists

Pull requests run lint, typecheck, unit tests, the public guard and the proof smoke
on `ubuntu-24.04`. The same check on `macos-15` runs on every push to `main` and on a
manual run of `check.yml` (the way to see it on a branch before it merges); on a pull
request the macOS job is skipped and reports as passed (`.github/workflows/check.yml`,
`package.json:8`). A tag re-runs that check, builds each target on its own runner,
attests, applies the ordering gate and waits for the `release` environment's reviewer
(`.github/workflows/release.yml:61-120`). Native update qualification is a hand-run
script for a disposable Linux VM with a fixture origin
(`scripts/qualify-update-linux.sh:1-20`). `docs/evidence/` holds evidence for
`v0.1.0-rc.1` and `v0.1.0` only, while eight final releases `v0.1.0`–`v0.1.7` were
published between 2026-09-22 and 2026-09-27. The gap: nothing mechanical connects a
final release to a native journey, a real update from the previous release, or a
canary.

### G.2 Proposed gates

**Journeys against the real release candidate.** `qualify.yml` runs when a
prerelease `vX.Y.Z-rc.N` is published, on GitHub-hosted runners (a fresh VM with
`sudo` each run): `ubuntu-24.04`, `ubuntu-24.04-arm`, `macos-15`, through the real
Release and Sigstore path, not the fixture origin.

**Linux means Ubuntu in the first phase** (Matěj, 2026-09-28). The journeys run
on Ubuntu runners and on Ubuntu VMs of the release the fleet runs: Machines asserts
Ubuntu 24.04 (noble) for Organization work VMs (Machines
`workloads/workspace-vm/ansible/roles/workspace_network/tasks/install.yml:2-6`).
Release notes and the manual call every other distribution "unverified"; the Linux
executables are not refused there, only not qualified. Hosted personal VMs run
Debian 13 today (Machines `docs/personal-vm.md:119-120`), only because the pool
host's creation script produced it, for no technical reason. Matěj decided on
2026-09-28 that they move to Ubuntu 24.04 at the next Machines rollout, so every
hosted Machine runs one distribution. It is a rebuild with state transfer, not an
in-place upgrade: the Machine keeps its identity, tailnet node and SSH host keys, and
the owner's home, sign-ins and Buddy are carried over, so nothing is set up again
([Launchpad parity](launchpad-parity.md), slice M6). Until a personal VM is rebuilt it is
"unverified".

| Journey | Ubuntu | macOS |
| --- | --- | --- |
| J1 First installation by `install.sh` with `LAZURIO_VERSION=<rc>` (`install.sh:5`), then `--version`, `self-check`, a Folder init | yes, with `--service systemd-user` and linger | yes |
| J2 Update from the previous final release to the RC by `lazurio update --version <rc>`, including the pre-switch probe | yes, supervised | yes, unsupervised |
| J3 Folder refresh: a Folder rendered by the previous release upgraded by the RC's template (`profile-update` / `machine folder-refresh` with a fixture handover) | yes | yes |
| J4 Launchpad under the unit: start, `/health`, `kill -9` and automatic restart, `systemctl --user restart`, a restart loop that never reaches `failed` | yes | n/a (unsupervised start and stop) |
| J5 Hosted trust behind a stand-in gateway (the setup of `docs/evidence/hosted-entry-linux-arm64-2026-09-26.md`, scripted) | yes | n/a |
| J6 Recovery drill: induce R1 (unknown Folder key), R2 (unreadable `high-water`), R3 (a fixture candidate that passes the probe and dies under the unit), R4 (non-executable active binary); assert the page, the health answer, `recover --json`, and the canary-free issue body | yes | R1, R2, R5 |

A real reboot stays in the manual VM qualification (a runner cannot reboot and
continue).

**The final release refuses without them.** The release job for a final tag requires
a successful `qualify.yml` run of an RC whose commit equals the final tag's, or
differs only under `docs/evidence/`. Otherwise the draft is deleted and nothing is
published, like the ordering gate.

**Canary stage.** Every hosted Machine of the pilot Organization on the candidate,
then the recorded smoke test's green light (G.3; 8 hours until 2026-10-31).

**Every recovery issue ends with a regression test.** The issue template sets the
label `recovery` and asks for the fingerprint. The PR that closes it adds
`tests/recovery/<fingerprint>/`, a fixture reproducing the check; J6 runs every
fixture there, so the drill grows with each field failure. The release job lists open
`recovery` issues in the draft release notes.

**A fast lane is a requirement, the canary is not its variable.** Without rollback
a broken Machine waits for a fix. The RC→final path (J1–J6 plus review) should fit in
one working hour; the canary stage of a fix release is the same stage on the same
Machines, ending in a smoke test (root decision 0166 point 6 and its addendum of
2026-10-31 give no exception). The gate changes only by Matěj's recorded decision
in the register, never by a line in an evidence PR. The time a fix needs is
therefore the fix lane's own plus Ring 0 and the smoke test, and the Recovery mode
of D is what covers the Machine meanwhile.

<a id="g3-canary-stage-8-hours-on-every-machine-of-the-pilot-organization"></a>

### G.3 Canary stage: every Machine of the pilot Organization, then the smoke test

Decided by Matěj on 2026-09-28 (Q5), replacing the earlier proposal of 24
hours on one Environment.

**Changed on 2026-10-31 (root decision 0166, addendum 2026-10-31):** the 8-hour
window is replaced by one recorded end-to-end smoke test on the candidate. Once
every in-scope Machine runs the candidate healthy, a thread signs in as a test
account of the pilot Organization (its Organization Owner or an Organization Member), checks the main path and
gives the green light; that ends the stage. The record is `lazurio.canary.v2`
([release cycle](release-cycle.md#qualification-and-the-canary)). Matěj accepted
that slow failures (memory growth, timers, nightly jobs) are then caught in use,
under Recovery mode and fix-forward. Every candidate from version 0.1.19 on needs
the smoke record; a candidate cut before this change keeps the 8 hours its own tree
checks.

**What "every Machine of the pilot Organization" means for the release job.** After
`qualify.yml` passed, the candidate is rolled by its exact tag to the stage's
Machines. **Scope confirmed on 2026-09-28, amended by root decision 0204 point 7
on 2026-10-16:** the pilot Organization is LazurioExampleOrganization, the
public reference Organization; the stage covers every one of its Environments as
the work VMs, plus at least one personal VM of a user, outside it because it
has no personal Environment. Each is rolled through
the path that pins its release: the Organization's owner overlay for work VMs, the
personal lane's pin for personal VMs (Plan, Permit and apply per Machine, the existing
path). Root decision 0166 point 6 requires both groups, so the rebuild of the
users' personal VMs on Ubuntu 24.04 (G.2, parity slice M6) comes BEFORE the first
canary stage: the stage does not start until every in-scope Machine runs the
candidate, and no final release passes without a personal VM in the count. A
Machine that cannot take the candidate blocks
the stage. Narrowing the scope is Matěj's decision recorded in the
register, never a line the `release` reviewer accepts. The stage starts when the
last of these Machines runs the candidate, proven by its `lazurio update status
--json` (`active` equals the candidate) and a healthy Launchpad. Which personal VM
takes part is the reviewer's to state, by its opaque id only. Rollouts and restarts
in the pilot Organization need no consent or window, and the next ring follows
only after browser acceptance there
([release cycle, Canary](release-cycle.md#qualification-and-the-canary)).

**What is observed during the stage**, on every Machine:

- the checks R1–R5: no Machine enters Recovery mode, and `lazurio recover --json`
  answers `healthy` at the start and at the end;
- the Launchpad's health: `/health` answers the candidate's version in normal mode,
  and `NRestarts` of the unit does not grow except by deliberate restarts;
- no Recovery issue filed in the public repository whose structured body names the
  candidate;
- module starts: the modules users work with start and open through the Launchpad or
  `lazurio module open`. Until the Platform Launchpad serves hosted Machines
  ([Launchpad parity](launchpad-parity.md)), the resident Launchpad still starts
  modules there, and the stage observes the Platform's CLI (`update status`,
  `self-check`, `recover`) and the resident's module starts;
- real work, including a Folder refresh and a Launchpad restart on at least one
  Machine;
- since 2026-10-31, the smoke test: the main path as the test account (sign-in,
  the Launchpad and its Apps, a module started and opened, the chat), ending in the
  green light.

**What ends the stage early.** Any Machine entering Recovery mode on the candidate; a
Recovery issue naming it; the unit restarting on its own; a module that started
before the candidate and does not start under it; a user of the pilot
Organization reporting a regression. The candidate is then not promoted. Its
Machines stay on it (no rollback) and receive the fix as a new candidate, which
re-enters at the first ring (G.5) and starts a new stage.

**Who promotes, by which evidence.** The final tag is cut at the candidate's commit
(the release job already requires the same commit, G.2). The evidence PR adds
`docs/evidence/release-vX.Y.Z.md` with, per Machine and sanitized: the candidate's
`update status`, `lazurio recover --json` at start and end, `NRestarts` at start and
end, the start of the stage (the last Machine) and its end, the issue search result,
and the module starts observed. The `release` environment's reviewer, a Kolega whose
GitHub rights allow approving it, approves the final release only with that PR
merged.

**How it fits staged releases.** The pilot Organization is the first ring after the
qualification ring (G.5). A final release is a release that has passed it; it then
moves to the remaining Organizations in steps.

### G.4 Machines without rollback

Decided by Matěj on 2026-09-28 (Q6): "no rollback" binds Machines too. An
apply completes or does not start; it never returns to an earlier release as a way of
repair. One thing is not a rollback (decisions 0166 and 0205, addendum
2026-11-15): when an apply stops a running Environment to change its memory or
processor and does not confirm the result in time, the host tries to write back the
values this one change replaced and to start the Environment; releases and disk data
are never touched and the cause is repaired forward. The attempt can fail, and then
the Environment's actual state is read back from the host, not assumed. Applied to Machines, this is a proposal for a **separate Machines decision**;
nothing below exists in Machines today unless cited as such.

**What stays, because it is not rollback** (B's rule: nothing is restored after the
new state became observable):

- **The gateway configuration** is validated before it replaces the running one
  (`caddy validate` as `ExecStartPre`, Machines `workloads/workspace-vm/gateway.mjs:72`)
  and the running ingress rejects an invalid reload atomically; the catalog then
  restores its last good snippet set on disk (Machines
  `workloads/workspace-vm/README.md:665-679`). The rejected set never served, so
  putting the files back to what runs is atomicity.
- **The recovery of an interrupted apply**, which resumes the failed, Permit-backed
  apply under the same lock and finishes it forward (Machines
  `docs/interrupted-apply-recovery.md:1-8`).
- **The provider's rescue access** (Rescue or serial console) as the emergency way in
  when no authorized session remains (Machines `README.md:463-466`,
  `docs/ssh-bootstrap-and-recovery.md:95`).

**What goes:**

- **Restoring a previous resident tree** after a failed Doctor gate (Machines
  `workloads/workspace-vm/ansible/roles/workspace_resident/tasks/upgrade.yml:1-6`) and
  the restore of previous resident units (`workloads/workspace-vm/resident-activation.py:136-160`).
  It disappears with the switch to the Platform Launchpad anyway
  ([Launchpad parity](launchpad-parity.md), C.2).
- **Restoring a previous T3 Code release tree** (Machines
  `workloads/workspace-vm/native-release.py:146`, `:171-192`, called from
  `workloads/workspace-vm/resident-bootstrap.py:139-142`) and the retention of
  earlier trees "for rollback" (`workloads/workspace-vm/ansible/roles/workspace_t3/tasks/main.yml:54`,
  `:96-97`). In its place: verify the new tree before `current` names it, then
  forward repair.

**Recovery mode for Machines.** A failed apply returns complete evidence to the agent
that drives the rollout: the step that failed, the apply findings, the readback,
bounded and sanitized journal lines, and the pinned releases. That agent repairs
forward by a new Plan when the cause is the owner's input, or files an issue in
Machines when it is a Machines defect; the fix is a new release (G.5). An agent
inside the Machine repairs only the Lazurio layer (the Platform and the Folder,
through the Recovery mode of this document); it never edits files Machines owns
(units, gateway, network), which the next apply would overwrite.

**Pipelines instead of a way back.** Matěj (2026-09-28, translated): "We must
provide pipelines that, on a failure of Machines, identify and repair the problem by
a new release. Releases will be staged. So when something breaks, it will be on a
narrow number of users." The pipeline is the path above: failed apply → evidence →
rollout agent → Plan or issue → fix release → the rings of G.5.

### G.5 Staged releases (proposal)

A proposal for the Platform's release job and for a separate Machines decision; no
ring exists today.

| Ring | Who | Enters when |
|---|---|---|
| 0 | The qualification ring: `qualify.yml` on runners, and a disposable local Ubuntu VM applied by the Machines playbook ([Launchpad parity](launchpad-parity.md), C.5) | A release candidate of either repository is published |
| 1 | Every Environment of the pilot Organization, LazurioExampleOrganization, and at least one user's personal VM (G.3; root decision 0204 point 7); the Machines, T3 Code and MausBot runbooks call it Ring 0 | Ring 0 passed; the stage of G.3 and its smoke test's green light |
| 2 … n | The remaining Organizations in steps, for example one further Organization, then the rest | The previous ring's evidence is merged; after ring 1 also its browser acceptance (root decision 0178) |

**What promotes a release from one ring to the next:** every apply in the ring
`completed` with a green readback; no Machine of the ring in Recovery mode on that
release; no Recovery or Machines failure issue naming it; and the ring's own gate:
for ring 1 the smoke test's green light, with no minimum window (root decision 0166,
addendum 2026-10-31); for the later rings the gate, a time included, that the
Machines decision sets. The
evidence is a file in the repository's evidence ledger, and the next ring's owner
overlay change cites it. Organizations' owners keep the Permit for their Machines;
a ring marks a release eligible, it does not push it.

**A defect found in a ring** stops that release's promotion. The Machines that run it
stay on it, with the evidence, and are not rolled back; the defect is repaired by a
new release that re-enters at ring 0 and passes every ring again up to the failing
one. The fast lane of G.2 applies to the path, not to the ring gates: a fix release
passes ring 1 by the same stage and smoke test, and a change of that gate exists
only as Matěj's recorded decision, never as a line in the evidence.

## H. Migration of existing installations

State in the field, `v0.1.0`–`v0.1.7`: every Machine with a `lazurio update` or an
offline update has a `previous` link and two version directories. Supervised
installations (not hosted Machines, see Context) also have
`lazurio-rollback.service`, `OnFailure=` in the Launchpad unit and possibly a
`pending.json`.

**The update to the first release without rollback (call it vN) is performed by the
old updater.** It still writes `previous`, a marker, and still switches back if vN is
unhealthy. That is the last rollback that can happen, it cannot be prevented without
blocking the update, and it only happens if vN fails. vN's health socket answering
`503` in Recovery mode (C.1) makes the old updater's decision correct. **Accepted by
Matěj on 2026-09-28.**

**vN converges the leftovers**, in a migration kept apart from current-direction code
(`src/update/migrations/remove-rollback/` with a README, its entry points and the
condition for its deletion), run under the update lock at the start of `update` and
`install`; `recover` only reports it:

1. A marker: `not-switched` → delete it. `switched` and the Launchpad healthy at `to`
   → delete it and raise the mark. `switched` and unhealthy → delete it, leave the
   selector, report Recovery mode (no undo). Unreadable → `state-invalid`, untouched,
   as today.
2. `lazurio-rollback.service` carrying the installer's marker line → delete the file.
   The Launchpad unit carrying the marker → rewrite it to F.1, `daemon-reload`, no
   restart (the new `Restart=` applies from the next exit). A unit without the marker
   is someone else's and stays (`src/update/install.ts:173-184`).
3. `previous` → delete the link; prune all versions except the active one.

Order is not critical: once vN is active nothing writes a marker, so a leftover
rollback unit, run by the old `previous` binary, finds no switched marker and does
nothing (`src/update/activation.ts:177-193`). Step 3 removes the manual back door
(`previous/lazurio update rollback`) at the first mutating command run by vN or later:
the user's next `lazurio update`, or a Machines apply whose staged pin is vN or
later (an older staged binary runs its own code and is refused `below-floor`).

`update status` reported `legacyRollbackState: true` until the migration ran, like
"Folder refresh needed". vN is `v0.1.8`; the migration and `legacyRollbackState` were
deleted together with raising `minimum_updater_version` to `0.1.8`, so no older
updater can produce the state any more ([product update](update.md), "Installations
from releases with rollback").

**What the Machines role must stop expecting** (texts in A.2): a `previous` version
after `updated`, "its owner rolled back" as a reason for `ahead`, and "exactly the
high-water version re-activates it after a rollback". After vN the active version
equals the floor unless the selector is damaged, so `ahead` means only "the user
updated beyond the pin". New for Machines: `activation-unhealthy` from `install` is a
Recovery-mode finding with the bundle in the readback, never a retry; the gateway's
static page for the Launchpad host (C.2, 2b); and its own rule without rollback
(G.4).

## I. Decisions to amend

- **F13** (`docs/decisions.md:573-617`): the durable floor stays; add that there is
  no retained previous version and no program rollback, pointing to F21. Its
  acceptance row lists "two retained versions" (`docs/acceptance.md:72`).
- **F17 addendum 2026-09-28**, point 3 (`docs/decisions.md:1028-1029`): "`lazurio
  update rollback` stays what it is, the way back from a failed update" is withdrawn
  by F21. Also `:957` ("with its own floor and rollback") and `:1067-1072` (the manual
  line about rollback).
- **F4** (`docs/decisions.md:235`, `:274`): "rollback retention" leaves the
  pre-public-release gates; "Program rollback and data recovery are separate" becomes
  "There is no program rollback; data is repaired forward".
- **F18, F19** (`docs/decisions.md:1156-1175`, `:1264-1266`): the rollback paragraphs
  shrink to the fact that older executables refuse such a Folder.
- **Root decisions** (`manual/decision-register.md`): 0161 (`:97`) gives the Platform
  "vlastní floor a rollback, F13" and needs a root PR. 0132 (`:68`, rollback scenarios
  in shaping) is design practice and stays. 0136 (`:72`) promises a rollback for the
  legacy root's Source → Managed migration, not this product; noted only. 0033 (`:22`)
  is GEN2 history.
- **Generated manual:** `src/folder/manual.ts:726-727`, `:768-769`, `:779-780`, replaced
  by a "Recovery mode" section in `manual/troubleshooting.md` for every preset at
  `base-instructions-10` (today `base-instructions-9`, `src/folder/render.ts:29`).
- **Machines** (separate decision, not this repository's): no rollback in applies,
  forward repair through a new release, and staged rings (G.4, G.5; Q6).

Proposed wording, in the style of `docs/decisions.md`. **Recorded as F21 in
[decisions](decisions.md#f21--recovery-mode-instead-of-rollback) on 2026-09-28**,
where it is corrected to what Matěj decided; the block below is kept as
proposed:

> ## F21 — Recovery mode instead of rollback
>
> **Matěj's decision 2026-09-28, direction; not implemented.** Recorded from
> Matěj's words: rollback must not be the safety net; when something breaks, the
> Environment starts an agent to repair it, or delivers every material for a fix to
> GitHub, and the pressure lands on tests and CI/CD so that releases become stable.
> "No back doors for rollback."
>
> **No program rollback.** The product never returns to an earlier version or state
> after the new one became observable. `lazurio update rollback`, `--auto`,
> `lazurio-rollback.service`, `OnFailure=`, the retained `previous` version,
> `pending.json` and the switch-back after an unhealthy restart are removed. What
> stays is atomicity and refusal: nothing is left half-written, a candidate proves
> itself (self-check and a read-only Launchpad start on a private socket) before the
> selector names it, and no path goes below the version floor, which the high-water
> mark keeps durable. The switch is the commit.
>
> **Recovery mode.** When the Launchpad cannot serve its normal page for a reason it
> can name, it keeps running and serves one page with one action: start a repair
> agent with a prepared assignment and the sanitized evidence. `lazurio recover` is the
> same use case on the CLI. The agent repairs forward within the assignment's mandate
> or files the evidence as an issue in `Lazurio/LazurioPlatform` (root decision 0163)
> without the operator's confirmation. The automatic body carries only structured,
> non-free-text fields that passed a deterministic gate; the journal tail and any free
> text leave the Machine only when the repair agent attaches them after reading them
> under the same gate, and the operator sees the exact body that left. Every entry
> into Recovery mode is recorded, also after a local repair ("otherwise the repair
> never becomes a test"), and each such issue closes with a regression test. The Launchpad unit restarts
> always and never ends `failed`. When the executable cannot run at all, the hosted
> gateway serves a static page that sends the operator to T3 Code and the Folder's
> manual. On a workstation the operator copies the prompt into the agent application.
>
> **Quality instead.** A final release requires the journeys of
> [recovery mode](recovery-mode.md#g-what-forces-quality-instead) on disposable
> Ubuntu and macOS runners against the real release candidate, and a canary stage of
> 8 hours on every hosted Machine of the pilot Organization with its evidence; the
> release job refuses a final tag without the former. Linux means Ubuntu in the first
> phase; other distributions are unverified. The target is Ubuntu 24.04 on every
> hosted Machine: Organization work VMs run it today, hosted personal VMs run Debian
> 13 until their rebuild at the next Machines rollout, which precedes the first canary.
>
> **Machines too.** An apply completes or does not start and never returns to an
> earlier release as a way of repair; defects are repaired by a new release through
> staged rings. Its application in Machines is a separate Machines decision.
>
> **Accepted consequence.** A release that passes every gate and still fails on one
> Machine leaves that Machine's Launchpad in Recovery mode until a fixed release.
> T3 Code, the operator's tools, the Folder and the repositories are unaffected. The
> update to the first release without rollback is still performed by the old updater
> and may switch back once; that last switch-back is accepted.
>
> | Alternative | Trade-off / disposition |
> | --- | --- |
> | Keep rollback as a safety net | Fast relief on one Machine; hides faults and keeps a second code path alive; rejected by Matěj |
> | Keep only the automatic switch-back after an unhealthy restart | Smaller, but the new version was observable and may have written state; it is rollback by the rule above; rejected |
> | Recovery page from a separate program | Survives a broken executable; a second runtime and supervisor to build and qualify; rejected in favour of the gateway's static page |
> | Recovery mode in the Launchpad plus `lazurio recover` | One core, no new process, reaches the operator where they already are; selected |
> | A private intake from which maintainers write the public issue | Two gates and a reader before the public; an endpoint, a private repository and an agent pass to run; kept as the fallback if structured issues prove insufficient for fixes |
>
> This amends F4, F13, the F17 addendum of 2026-09-28 (point 3), F18 and F19 as listed
> in [recovery mode](recovery-mode.md#i-decisions-to-amend), and the
> [product update](update.md) contract.

## J. Slices and questions

### J.1 Slices, each reviewable and releasable

1. **Decision and contract.** F21 and the rewritten texts of A.2. No code.
2. **`lazurio recover` and the sanitizer.** Core use case, R2/R5, bundle, the
   structured issue body and the tier-2 attachment, fingerprint, prefilled link,
   canary tests. Additive; first release that files
   evidence.
3. **Recovery mode in the Launchpad.** R1 instead of exit, the one-action page, health
   `503`, admission from the handover, the manual section at `base-instructions-10`.
   Additive.
4. **Activation without undo (vN).** The `--launchpad` probe, switch as commit,
   `activation-unhealthy`, the F.1 unit, removal of A.1 rows 1–12, the migration of H,
   rewritten qualification and tests. Needs 2 and 3 released first, so a failure after
   the switch lands somewhere.
5. **Quality gates.** `qualify.yml` J1–J6 on Ubuntu and macOS, the release-job
   lookup, templates, `tests/recovery/`, the canary stage's evidence file (G.3).
   Parallel to 2–4; active before the final tag of 4.
6. **Machines.** Role texts of H, `activation-unhealthy` as a finding, the gateway's
   static page. After 4. The rule without rollback (G.4) and the rings (G.5) follow
   the separate Machines decision.
7. **Follow-ups.** T3 thread start (fork); same-version repair of a damaged active
   executable (today a no-op, `docs/machine-handover.md:336`), which is forward
   repair; probe-before-rename for release archives (B, case 5); deleting the
   migration.

### J.2 Questions for Matěj

- **Q1 — Is the switch-back after an unhealthy restart rollback?** **Decided
  2026-09-28:** yes (B, case 2); it is removed. The alternative, keeping it as "atomic
  activation", was smaller but the new version has already run.
- **Q2 — An issue for every entry into Recovery mode, even after a local repair?**
  **Decided 2026-09-28:** yes, "otherwise the repair never becomes a test".
- **Q3 — Workstation: is "copy the prompt into your agent app" enough?** **Decided
  2026-09-28:** yes for now; revisit when T3 Code can start a thread from outside.
- **Q4 — User confirmation before an issue leaves the Machine?** **Decided
  2026-09-28 on Matěj's delegation:** no confirmation; variant (a) narrowed
  (E.3). The automatic issue in the public repository carries only structured fields
  after the deterministic gate; the journal tail and free text stay on the Machine
  until the repair agent attaches them after reading them under the same gate. The
  private intake (c), which this shaping had recommended, is the fallback if the
  structured issues prove insufficient for fixes.
- **Q5 — Canary soak?** **Decided 2026-09-28:** 8 hours on every hosted Machine of the
  pilot Organization (G.3), not 24 hours on one Environment. **Changed 2026-10-31**
  (root decision 0166, addendum 2026-10-31): no window; the stage ends in one recorded
  smoke test as a test account of the pilot Organization and its green light.
- **Q6 — Does "no rollback" bind Machines too?** Its resident and T3 release trees
  restore a previous tree after a failed activation (Machines
  `native-release.py:146-192`). **Decided 2026-09-28:** yes. What stays, what goes,
  Recovery mode for Machines and the staged rings are in G.4 and G.5, as a proposal
  for a separate Machines decision.
- **Q7 — `previous` in `update status`: drop or keep `null` for one release?** Drop;
  the only known reader, Machines, does not read it.

## What this shaping could not determine

- Which Machines outside the hosted fleet have the Platform units: Machines never
  passes `--service`, but workstations and qualification VMs are inventoried nowhere
  this document may read.
- Whether GitHub-hosted Ubuntu runners give a systemd user manager with linger for
  J1/J4; the first `qualify.yml` run proves it or moves them to a disposable VM.
- Whether `v0.1.1`–`v0.1.7` were qualified without an evidence document.
- T3 Code's thread-start interface: upstream pull requests are open, and the
  `Lazurio/t3code` fork was not inspected.
- The exact GitHub behaviour of the Team bot's token outside its installation (E.3,
  E.5); for the fallback (c), whether the "Lazurio for GitHub" broker can host an
  intake endpoint and whether an App installation token may submit a private
  vulnerability report. All read from GitHub's documented model, none tried.
- Whether the structured tier-1 body alone is enough to reproduce most faults; the
  first field failures show it, and they decide whether (c) is revisited.
