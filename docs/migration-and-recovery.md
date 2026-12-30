# Migration and recovery contract

Every mutator must refuse unrecognized state before its first write.

## Three independent transactions

| Operation | Reads | May change | Must not change |
| --- | --- | --- | --- |
| Product upgrade | Authenticated release metadata, installed version, compatibility, current profile revision | Staged product version and its compatible generated output, activation pointer | Repo history, worktrees, Personalspace, module content, user preference intent |
| Profile update | Current preferences, expected revision, installed templates and ownership manifest | Versioned preferences and enumerated generated instructions/config | Installed software, credentials, repositories, runtime data, grants |
| Legacy source-working → Lazurio Environment migration | Exact source inventory, mount/Git/process state, supported destination, approved plan | Lazurio Folder placement and ownership transition using a dedicated migration procedure | Work loss, silent branch reset, remote rewrite, secret copying or automatic publish |

Organization Git synchronization is a fourth, separate and explicit operation with its
own command, lock and outcome. See [content synchronization](content-sync.md)
for how updates invoke it and preserve the user's work.

A working profile belongs to the individual Machine installation. Changing it here
does not update any other Machine used by the same user. Profile transport or
copy is outside this first capability; no automatic sync is part of upgrade.

## Shared local migration use case

The official installed CLI can complete migration without a running Launchpad, source
checkout or separate Folder Factory installation. CLI and Launchpad invoke the same
application-core use case; neither carries its own migration implementation. The core
orchestrates inventory, approved plan, verified checkpoint, transition and recovery
through platform adapters. Folder Factory supplies only profile-based owned content.

Equivalent inputs, authority and initial state must yield equivalent plans, checks,
effects and recovery outcomes through either interface. Both share the same operation
lock and recovery state; simultaneous CLI/Launchpad requests cannot create two writers.
UI presentation may differ. No command names, packaging split or new service are selected
here, and these requirements do not claim an implemented migrator.

## Common mutation discipline

1. Identify the user, Machine Owner and parent provider or hosting operator boundary. Check
   exact filesystem/remote identity, platform capability and necessary live rights.
2. Acquire one owner-controlled operation lock and capture expected current revision.
   A stale lock is not deleted on age alone; verify owner process and recovery state.
3. Build a read-only plan. Enumerate owned paths, expected old digests, target schema,
   disk requirements, compatibility, running consumers and recovery checkpoint.
4. Stage in the same filesystem where atomic replacement is promised. Verify
   authenticated artifact provenance, digest, archive path containment, permissions,
   platform and no symlink/hardlink traversal. Refuse unsupported mounts/case collisions.
5. Recheck lock, fingerprint, preference revision and running-process policy before
   activation. An intervening edit invalidates the plan and requires a new preview.
6. Activate one coherent generation. Persist enough local non-secret operation state
   to distinguish prepared, activated and validated states after a crash. Do not build
   a second general workflow database: the installed manifest and bounded journal
   belong to the installer, not to access authority.
7. Verify the actual installed command and affected consumers using the activated
   version. CLI migration does not require launching the graphical interface; verify
   Launchpad readiness when it is an affected running consumer. On failure follow [forward recovery](update.md). Report
   exact state and recovery action, never success merely because files copied.

Separate renames do not make a multi-file change atomic. Preserve unrelated work,
check actual files on recovery and test interruption at each replacement boundary.
The release policy governs retention of installed versions.

### Folder operation lock

`withFolderOperationLock` uses a persistent
`.operation-lock` directory with an exact `protocol` marker. Nonblocking native
`flock` on its open directory descriptor provides exclusion; close/process death
releases that exclusion without unlinking or replacing the lock inode. Callers still
bind the same canonical owned state directory and inspect pending transaction recovery
under every acquired lock before starting new work. The lock is not a transaction
completion marker. Parent, inode, marker custody and contents are rechecked before
mutation and on release; unknown content and replacement are preserved and refused.

Preserve and refuse an unmarked or partial lock directory, even when it appears
ownerless. A crash during first marker initialization may require explicit repair.

The native adapter uses pinned Bun FFI and explicit O_CLOEXEC on the directory
descriptor; an executed consumer must not retain an installer's lock after it dies.
Local ext4 on Linux is the bounded qualification target.
The runtime qualifies ext4 by its stable statfs magic number (which also denotes
ext2/ext3 and does not qualify those filesystems). Other filesystem types and
other systems fail closed before creating the lock. FFI remains an
experimental runtime dependency requiring standalone/native release qualification.
The directory is never pruned: unlink/recreate could split cooperating waiters
between independent inodes. This is cooperative local exclusion, not a security
boundary against a same-user process able to replace the owner tree.

Dependency lifecycle operations deliberately continue to use the prior retained
mkdir lock via `acquireRetainedOperationLock`. A module's preparer/app may outlive
its owner; releasing exclusion on owner death without proving descendant cleanup
could admit a second writer. Native protocol upgrade for that consumer requires
its own lifetime/drain evidence. Both adapters use the same reserved path and
refuse each other's protocol, never create two independent locks for one owner.

Tests currently exercise native fixtures, contention, callback failure,
process termination and preservation of unexpected lock contents. This is cooperative
local exclusion, not a security boundary against same-user attackers or ancestor
replacement, and not evidence for network filesystems or durable transactions.

## Product upgrade and profile changes

### Development fresh Folder initialization

On the fresh path, `initializeFolder` creates the directory exclusively beneath a
stable owner-controlled parent. It writes the preset's generated outputs and
starts revision 1 in `.lazurio`. For an existing handover layout, follow the
separate [Machine handover checks](machine-handover.md).

Under the common lock, a fresh initialization writes the proposed preferences and
manifest to `.lazurio/transaction/before.json` as a version-2
`fresh-folder-initialization` record. This
record is deliberately not a profile-update journal and cannot be consumed
by profile resume or incomplete-update retirement. All files use exclusive creation
and file sync; their identities and bytes are checked before moving the retained
journal to `.lazurio/history/initialization`. Separate `created-agents.json`,
`created-preferences.json` and `created-instructions.json` receipts retain each
created file's device/inode from its open handle. Directory syncs follow before success.
No existing path is overwritten and no failure handler recursively removes data.

A failure before the journal or a creation receipt leaves the attempt in place.
Keep it for explicit repair. Use `folder-init` only with fresh synthetic paths.

`resumeInitialization`, exposed as `folder-resume --folder <fixture>`, completes a
recognized interrupted initialization under the same operation lock. It validates the
profile/manifest against the current renderer and accepts only an ordered prefix of
the original writes. Existing files require both exact bytes and their recorded
creation identity; missing files are created exclusively, never replaced. Receipts
without their file, files without receipts, edited files, unknown metadata, old
version-1 initialization records and occupied archives are retained and refused.
An interruption between file creation and receipt persistence remains a separate
repair case, not permission to adopt a matching file.

Completion rechecks all output bytes/identities, retains the transaction in history
and syncs directories. Retry after archive movement verifies the current revision-1
files; a later profile update cannot be undone through initialization resume.
Organization/Personalspace contents are neither inspected nor rewritten. Tests cover
each recorded initialization checkpoint, interrupted recovery/archive, identical-byte
foreign output, edits during recovery and the standalone CLI entrypoint.

The separate `folder-initialization-crash.test.ts` runs actual child processes that
exit without unwinding the lock callback at each recorded initialization checkpoint.
The processes reacquire native exclusion and resume the recognized initialization;
the original journal bytes survive in history. This is process-death recovery of
recorded writes, not recovery of an arbitrary partial write or power-loss proof.

Qualification must include competing recovery, legacy directory-lock refusal and
actual executed-consumer inheritance on each supported OS. Linux documents lifetime in
[flock(2)](https://man7.org/linux/man-pages/man2/flock.2.html). The development transport
uses [Bun FFI](https://bun.com/docs/runtime/ffi), which is explicitly experimental;
its adoption does not complete public-release
qualification. Do not add a force-unlock shortcut for unrecognized locks.

### Profile update and recovery

`updateProfile` in `src/folder/update-profile.ts` holds the Folder lock across
planning, preparation, application and finalization. A stale revision or conflict
blocks the update. A no-op keeps its revision. An ordinary update must never
adopt a pending attempt.

1. Recheck ownership, revision and generated files under the lock. Stage the
   accepted change in an exclusively created `.lazurio/transaction` directory.
   Retain the before snapshot, staged outputs, preferences, manifest and their
   identities. Write `prepared.json` last. File and directory syncs are required.
2. On application or explicit resume, `src/folder/apply-preparation.ts` validates
   the journal and compares active and staged files with the plan. Only a prefix
   of the replacement order is valid. An applied replacement must match the
   recorded file identity and content. For removal, check the old file before
   deleting it. For creation, refuse an occupied path. Preserve edits, foreign
   files with identical bytes, unexpected entries and ambiguous state.
3. Apply only the remaining operations. Verify the resulting state and archive
   the transaction at `.lazurio/history/revision-<nextRevision>`. Never overwrite
   an occupied archive. A retry after the move verifies the requested revision
   against active files and repeats directory syncs.

`profile-resume` requires the target revision. See
[CLI tests and fixture commands](development.md#native-profile-transaction-fixture-smoke).
Exercise interruption during staging, replacement, recovery and archive,
concurrent access, manual edits, link rejection, wrong revisions, permission
errors, disk exhaustion and preservation of unrelated files. These fixtures
do not establish power-loss durability or adoption by a running agent.

The development `retireIncompletePreparation` operation handles a narrower, explicit
repair case: a valid before snapshot and a recognized prefix of staging files, with
no prepared marker, while all three active files still match their original recorded
identities and coherent content. It moves the entire partial directory into
`history/incomplete-<recoveryId>` without deleting or overwriting any evidence. The
caller retains a 32-hex retry token; it is neither permission nor another state owner.
After interruption at archive rename, the same request validates the archived attempt
against unchanged active state and repeats directory syncs. A new preparation can then
start normally; retirement does not infer or apply the abandoned requested profile.

An empty attempt, unreadable snapshot, unexpected entry, prepared marker, changed
active state or occupied archive blocks this repair. Verify interrupted archive
and retry, preservation of staged bytes and successful subsequent preparation.

The development `inspectProfileChange` adapter binds this planner to an explicit
canonical owned Folder and its single `.lazurio` metadata directory under the shared
lock. It no longer accepts an alternate state-directory argument. Its state reader
uses `.lazurio/preferences.json` and `.lazurio/instructions.json`; every operation on
the same Folder must use `.lazurio/.operation-lock`. This folder-relative binding
avoids an independently writable global Folder registry and prevents cooperating
callers from selecting different state owners for the same Folder. Symlinked Folder
or metadata paths are rejected. Existing unknown metadata is preserved and blocks
use; the name alone is not proof of ownership, an import or a migration permission.
Installed creation/upgrade still require the custody and transaction gates. The reader rejects
nonregular/linked/shared-writable files, changed read snapshots, malformed UTF-8/JSON
and unknown entries that could represent pending transaction recovery. Each JSON
document is bounded to 16 MiB by the development decoder, not a published custom-profile
size promise. A missing file is an error, not permission to initialize fresh state.
Only persistent lock protocol metadata may be initialized; source, manifest, instructions and user
files remain unchanged. Actual persistence, journal recovery and installed CLI/UI
integration are not supplied by this read-only adapter.

The release declares supported preferences and generated-manifest versions. Backward
read compatibility is checked before stage; write compatibility is checked before
activation. Keep the original preference snapshot and the exact prior profile
artifacts. There is no program rollback ([product update](update.md), change of
2026-09-28): a forward migration that makes old software unable to read new state
is repaired forward, never by starting an old binary on incompatible data.

Preferences schema 2 has two optional keys added after its first release: `tools`, the
enabled catalog tools, and `toolNotes`, the user's notes for agents on required or
enabled tools ([F18 and its addendum](decisions.md#f18--enabled-tools-of-the-environment)).
The declared versions are unchanged, because the release reads every document written
before it, and a Folder that enables nothing and notes nothing keeps byte-identical
preferences. Each key is such a forward boundary only while it is present: binaries
older than that release refuse a Folder with a non-empty `tools` list or a `toolNotes`
object (unknown field, fail closed, nothing rewritten). An installation that a
release before 2026-09-28 rolled back below that release is repaired forward by
returning to it.

`src/folder/state.ts` defines the accepted manifest versions and validates the
owned output set for each. Generated outputs include `AGENTS.md`, the manual and
skills for supported harnesses ([F14](decisions.md#f14--agent-manuals-live-in-the-lazurio-folder)).
Upgrade an older supported manifest with the next Folder change. Create new
outputs only at unoccupied paths and refuse unsupported versions.

A profile update renders deterministic output without host secrets. It changes only
paths named in its ownership manifest, each matched to the expected old digest.
Untracked/unknown paths and edited generated files are preserved and block conflicting
replacement. Removed generated paths can be deleted only if still owned and unchanged.
New sessions select the new generation; existing sessions keep a pinned snapshot and
show restart-required state. Profile rollback is a new checked activation, not an
unconditional restoration over edits made since the previous activation.

Do not terminate unrelated processes to complete an update. Query the lifecycle owner,
request a bounded drain of affected managed processes and preserve open agent sessions.
If a running consumer cannot safely move, leave its old version installed and report
pending activation or require an explicit maintenance window.

## Legacy source-working directory inventory and preservation

Migration must run on each actual machine only after consent to its exact plan. The
supported Lazurio Folder is `<home>/Lazurio`; the recognized existing legacy Folder is
the in-place input, not an occupied-target error. A conflicting second target or ambiguous folder is a blocker.
Do not create a second active locator, infer identity from a basename, or recursively
copy a Lazurio Folder with nested `.git` files and claim preservation.

Inventory includes:

- Legacy source repo identity, full HEAD, branch, remotes and upstreams; staged, unstaged,
  untracked and ignored user files; local-only commits and ongoing Git operations.
- Every nested Organization/module/productionspace repo and permitted own Personalspace,
  including `.git` indirection, refs/reflogs, stashes, linked worktrees and their sidecars.
- Worktrees outside the Lazurio Folder, bare common directories and absolute Git path references;
  runtime selection, open files/processes, leases and service definitions referencing paths.
- Config and manifests with exact schema/version, custom files and generated ownership;
  credential references and access proof without reading/copying secret values into evidence.
- Filesystem/volume boundaries, case collisions, symlinks, permissions/ACLs and free space.

Verify recovery before mutation: preserve the whole relevant Git common directory,
working trees and mutable data with platform-correct permissions. `git bundle` alone
does not preserve untracked files, dirty indexes, worktree linkage or all reflogs.
Stashing alone is not a migration backup. No clean/reset/rebase is used to make the
inventory easier. A merge/rebase/am in progress blocks migration until its owner
resolves it. Unknown layouts receive a no-op report and a supported repair proposal.

For the one-way product conversion, this checkpoint protects recoverable history and
unique work; it does not require keeping old product worktrees operational after conversion.
Protected Organization and Personalspace Git/worktree functionality must remain intact.

Classify old files into Folder Factory-derived, user-owned and unknown using an exact old
release/source manifest plus reviewed mapping. Unknown files remain preserved; they
are not guessed to be obsolete. Do not treat all ignored files as disposable caches.
Before relocating any linked worktree use supported Git relocation/repair with
proof on a faithful fixture; never rewrite arbitrary `.git` pointer text blindly.

## Confirmed one-way, in-place conversion

Matěj selected in-place conversion, not a supported return to the old
source-working installation. Keep the Lazurio Folder, Organization repositories,
Personalspace and their worktrees at their existing paths.

The installed CLI/Launchpad core uses the selected profile from its compatible installed
distribution, previews the exact owned diff and applies it locally. Legacy Git provides
inventory/provenance and custom-change detection, not profile delivery: do not pull or
check out generated profile branches as the migration mechanism.

After preserving unique work and checking dependencies, retire only the old product's
Git metadata, recognized obsolete product files and its own disposable worktrees.
Preserve legacy history/custom work as recovery evidence, not a runnable old installation.
Organization/Personalspace repositories and their worktrees are not cleanup targets;
their existing directories are excluded from product cleanup and generated-output writes,
not merely left at the same paths. No recursive cleanup may cross these boundaries.
verify their Git common directories and indirections remain independent and functional.
Unknown files and edited instructions are preserved rather than blindly overwritten.
An unresolved dependency or unattributed work blocks the affected destructive step.

Recovery means protecting data and resuming or repairing forward. Returning the whole
Folder to a legacy Git checkout is not an acceptance requirement. There is no
product-version rollback either ([product update](update.md), change of 2026-09-28);
the separate legacy shared-workshop convergence contract is unaffected.

### Organization declaration adoption is a separate prerequisite

An Organization that needs canonical declaration adoption or inventory reconciliation
must handle that change in its own repository scope and review process. The product
migration does not create or rewrite Organization manifests to make discovery pass.
Read-only preflight reports missing or conflicting declarations; it is not evidence
of live provider authority.

Rehearse any separately authorized Organization conversion on synthetic fixtures,
preserve the original declarations and work, and verify compatibility with its actual
consumers before relying on the result. Folder migration then rechecks the resulting
prerequisites while retaining Organization and Personalspace paths outside its write
set. This separation does not introduce a new writer, schema or automatic repair path.

## Legacy source-working → Lazurio Environment phases and recovery

| Phase | Exit proof | Recovery |
| --- | --- | --- |
| Discover and plan | Exact inventory, known schema, approved owner/target, supported platform | No writes, no rollback needed |
| Checkpoint | Offline-restorable verified copy, refs/index/dirty/untracked/stash/worktree parity, enough space | Delete only own unused staging after safe cleanup check |
| Quiesce | Affected managed processes drained, active writers reconciled, fingerprint unchanged | Restart the exact old runtime; preserved sessions/files unchanged |
| Prepare owned output | Valid installed profile and staged generation; nested Git independence verified; unchanged working paths | Preserve checkpoint and existing data; refuse an invalid plan |
| Convert in place | Retire enumerated old product files/Git state and apply owned output; same Folder path and one runtime identity | Resume recognized phases or repair forward; no legacy-installation rollback required |
| Verify and allow writes | CLI and affected-consumer smoke, credentials operation proof, protected data/Git parity | Preserve new work and repair forward, never overwrite it with a checkpoint |
| Retire remaining product worktrees | Unique work/history preserved, no dependent consumers, exact cleanup inventory | Retain recovery evidence under an explicit retention decision |

After conversion begins, recovery is forward-oriented rather than a supported return
to the old installation. Compare inventories and preserve new work before repair.
Never silently discard new
work to recover a green check. Interrupted operations resume only from a recognized
journal phase and matching artifacts; ambiguity produces a no-op recovery report.

The optional developer source checkout is migrated separately from active Lazurio Folder
selection. Preserve unique legacy work and provenance; old product worktrees may be
retired under the checks above, unlike protected Organization worktrees. Do not redirect
its remote to Platform because the names look related. Platform is a separate repo.

## Legacy shared workshop → private or team workspace

Reconciled 2026-09-19 with [decision F2](decisions.md#f2--private-and-team-hosted-workspaces):
the team workspace is a first-class target, so this is a convergence, not a retirement
of shared use. It is an owner-led infrastructure migration, separate from local
environment migration. What ends is the legacy form: a shared directory with personal
or ambiguous credentials and unattributed work.

For each legacy shared workshop the owner chooses the target kind explicitly: a
delivered team workspace (one OS account, brokered identity, no personal credentials,
no Personalspace, changes through pull requests) or private workspaces, one per
user. Inventory sessions, working copies, dirty branches, stashes, jobs,
credentials and Organization-owned data with the authorized owner; do not inspect
foreign Personalspace. Attribute work to its owner or Team instead of copying the
shared directory to every seat.

Provision targets using the existing infrastructure owner. On a private target,
re-establish the user's identity through its provider flow; on a team target,
establish only the brokered identity. Never clone another user's credentials, and
remove personal credentials and sessions found on a shared Machine through their
owner rather than carrying them over. Preserve attributable drafts through authorized
Git branches or explicit scoped data handoff. Verify, per kind: peer denial for files,
process signals, network and credential use between separate workspaces; on a team
target, attribution of every change to the Team and revocation on GitHub blocking the
next provider operation. Disclose parent-operator access.

Drain the old workshop, prevent concurrent writers, redirect only owner-approved
entrypoints and verify the human and bot flows. After the agreed observation
and restore period, revoke old shared credentials through their owner, remove old
routes/services and retire the old shared profile and docs in their owning repos.
An unresolved attribution or restore test blocks decommission, not permission to
run two writable environments indefinitely. No current infrastructure is touched
by the Platform foundation.

## Legacy source checkout retirement

`development/Lazurio` is not a target standard component of a Lazurio Environment;
Platform development belongs in `productionspace/LazurioPlatform`. The GitHub repository
has been renamed; an existing `productionspace/LazurioFactory` checkout remains a legacy
local path until a separate guarded mount migration proves all consumers and worktrees.
Do not equate path relocation with runtime activation. Before retiring old source,
inventory shell/launcher/service paths, dependencies, scripts, open sessions, module
references and all linked worktrees in addition to refs/index/dirty/untracked/ignored
work. Prove no active consumer requires it and that recovery can restore the captured
state. Unattributed work or a remaining dependency blocks deletion; retain the checkout
as migration provenance until the explicit cleanup gate. This preparation deletes none.

The [two qualification modes](release-cycle.md) remain separate from migration. A fixture
is not a real-environment checkpoint. Integrated candidate activation in a legacy
source-working environment cannot bypass the explicit migration plan. A product downgrade
cannot restore a Lazurio Folder move, schema or user writes; the recovery plan
must evaluate each independently.
