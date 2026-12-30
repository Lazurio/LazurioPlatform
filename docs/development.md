# Development standard

## Start and navigate

Read `README.md`, `ARCHITECTURE.md` and the nearest `AGENTS.md`. Start at
`src/cli.ts` for commands and `src/launchpad/server.ts` for HTTP. Both use the same
application core. The installed product runs without developer scripts or a
Platform checkout. Keep source readable. Apply distribution optimizations at build time.

Follow ownership and consumers rather than arbitrary file-size limits. Keep a behavior with its state/validation owner. Extract a module when it gives a responsibility a clear home, eliminates duplicate logic or provides a useful test boundary. Avoid generic `manager`, `utils` or `service` layers with no specific invariant. A long coherent function may merit review; line count alone is not a defect and many tiny files can make navigation worse. Prefer named inputs, explicit return contracts at public seams, readable domain names and direct control flow. CLI and UI call the same operation; transport adapters must not duplicate business decisions.

## Mechanical quality and commands

Use the Bun version in `packageManager` with the frozen lockfile. Biome checks
formatting, imports and lint rules for the files selected in `biome.json`.

Run `bun run typecheck` at the root to check both the Platform and `apps/web`, as CI does. For the web package alone, run `bun run --cwd apps/web typecheck`. Both scripts call TypeScript 7.0.2 through the `typescript7` alias by path, because both versions provide a `tsc` command. Imports of `typescript` still use 5.9.3, which has the compiler API that module source analysis, the shell build and tests need. From 7.1 on Bun declares imports `with { type: "text" }` itself, so moving there also changes `src/modules/built/store.ts`.

```sh
bun install --frozen-lockfile
bun run check
```

`check` stops on the first failure and runs `check:static` (lint/format verification → strict typecheck → translations → public-input guard → standalone build → isolated CLI/HTTP smoke), then the behavioral tests. It does not publish, install a product or activate a profile. `bun run format` applies formatting, import organization and safe mechanical fixes to the configured scope; review the diff. `bun run lint`, `bun run typecheck`, `bun test` and `bun run check:public` are available for focused iteration. Tests and build checks remain authoritative together: Bun compilation does not replace TypeScript checking.

In CI (`.github/workflows/check.yml`) a pull request runs `check:static` and the tests in two time-balanced shards, each with four worker processes on a Linux runner of its own (`bun test --shard=N/2 --parallel=4`); one that changes only Markdown under `docs/` or at the top level runs lint and the public guard. Every push to `main` runs the same, and so does a run started by hand on a branch (`gh workflow run check.yml --ref <branch>`). For a pull request the Linux run on its exact head is the authority: a full local `bun test` on a busy host fails on timeouts and shared state that CI does not have, so run the files you changed locally and read CI for the rest. A worker runs each file in a fresh global, in any order and beside other files, so a test file must pass on its own and never rely on another file having run before it. Tests run a child process asynchronously (`tests/fixtures/run-child.ts`), never with `Bun.spawnSync`: on the pinned Bun, a spawnSync in a long-lived worker can miss its child's exit (oven-sh/bun#34069). `tests/timings.json` holds per-file durations that balance the two shards by time and start the slowest files first; refresh it with `bun test --parallel=4 --timings=tests/timings.json --update-timings` when the slowest files change. A missing or stale entry only changes the split and the order.

## Comments and contracts

Comment why a choice exists, the invariant it protects, a non-obvious failure mode or a boundary the type system cannot enforce. Do not narrate each statement or repeat names in prose. Keep comments adjacent to the owning logic. A public operation should explain its inputs, side effects, rejection behavior and authority requirements where those are not obvious. Link a lasting architectural tradeoff to its decision instead of copying a second decision into comments. Temporary TODOs identify the owning issue or plan step; they are not permission to bypass safety.

## Tests and CI acceptance

Exercise the public behavior, including refusal and recovery. Keep tests independent
of implementation text except where a static policy requires it. Use synthetic
fixtures and isolated paths for writes, interrupted transactions and concurrent
processes. Check that unrelated data survives.

`bun run check:cli` compiles `src/cli.ts` against an empty Machine fixture. It runs
the candidate smoke test in a temporary home without development tools on PATH,
updates the profile through the CLI and checks the result over HTTP. It fetches
the embedded page, JavaScript and CSS. Browser use and installation have separate
[acceptance criteria](acceptance.md).

Run PR CI on Linux with the exact Bun pin and frozen lockfile. Pin third-party actions to verified immutable commits, keep permissions read-only and avoid secrets in pull-request jobs. Every CPU advertised as supported needs native acceptance evidence, not just successful cross-compilation.

## Public inputs: implemented narrow guard

`bun run check:public` reads Git-tracked and untracked, non-ignored publication candidates, checking both index blobs and worktree bytes. A safe unstaged replacement cannot conceal a staged credential; safe differences remain allowed. It rejects `.env` variants, conventional secret/private/Personalspace paths, key extensions, tracked dependency/build output, non-regular files and recognizable private-key/GitHub-token patterns. It emits paths and failure categories, never matching contents.

Review history, diffs, release inputs and artifact provenance separately. The guard
does not scan Git history, ignored files, dependencies or binaries. It cannot
determine whether content belongs in a public repository.

## Folder changes

`src/folder/render.ts` renders Czech or English instructions from a validated
profile. The generator owns only enumerated outputs. It never relocates or
translates Organization or Personalspace content.

Any change of the generated bytes moves `instructionTemplateRevision` to the next
number in the same pull request, and `tests/folder-template-revision.test.ts` pins the
new rendered digest beside it (decision F14, addendum 2026-10-03).

A change of generated Folder text therefore touches more than the template:

- `instructionTemplateRevision` in `src/folder/render.ts` moves to the next number, and
  `tests/folder-template-revision.test.ts` gets the new digest; the failing test prints
  it ("the outputs render <digest>"). Within one unmerged pull request the digest of
  the same revision may be rewritten. If another open pull request takes the same
  revision, the one that merges second renumbers and recomputes its digest.
- The expected revision in `tests/folder-tools.test.ts` follows, and the snapshots of
  `environment-ssh`, `folder-manual`, `folder-render`, `try-overlay-preset` and
  `try-visitor-instructions` are refreshed with `bun test -u <file>`; review the
  snapshot diff as the change itself.
- Some sentences are pinned word for word (`tests/folder-manual.test.ts`,
  `tests/folder-vault-line.test.ts`); rewording them means updating those tests in the
  same pull request.
- `tests/folder-mechanisms.test.ts` requires every decision number cited in
  `mechanisms.md`, `admin.md` and the `admin-request` skill to be in
  `docs/decision-register.md` on the same branch: do not cite a decision that only
  another open pull request adds.
- The generated `AGENTS.md`, with the longest voice, must stay within 32 KiB
  (`tests/folder-template-revision.test.ts`). The tool lines of `src/tools/catalog.ts`
  also land in it.

`src/folder/preview.ts` is the shared read-only use case joining profile validation,
rendering, digest calculation, injected inventory and reconciliation. Invalid profile
or prior digest stops before inventory; inventory failure propagates. A real temporary
directory test proves that preview preserves instructions and unrelated user files.
Applying a change rechecks ownership, revisions and filesystem state under the
[operation lock](migration-and-recovery.md#folder-operation-lock).

Development entrypoint: `bun run src/cli.ts folder-preview --folder <canonical-fixture-path>
--profile '<profile-json>' [--previous-digest <sha256>]`. Use only your own stable
synthetic fixture, not a live Lazurio Folder. The directory must be canonical, owned
by the current user and not group/world writable; symlink paths are rejected. These
checks do not protect against hostile concurrent parent-directory replacement.
The command prints a JSON preview, returns 0 for a valid proposal, 2 for a blocked
plan, and 1 for invalid input or unavailable inventory. Errors omit raw input and
private filesystem paths.

For `folder-preview` and `folder-init`, pass `--access local --locale cs
--detail concise` or a complete `--profile` JSON object. The CLI rejects mixed
forms. With individual flags it detects the execution OS and takes the purpose
from the workspace preset. It validates an explicit `--purpose` from older callers.
Profile changes require the access mode of the selected preset. The updater can
also pass `--coordination` without effect. A supplied `--previous-digest` is
inventory input and cannot establish ownership.

`profile-preview --folder <canonical-fixture-path> --expected-revision <revision>`
uses the same profile choices but reads the fixture's `.lazurio/preferences.json`
and `.lazurio/instructions.json` under the common operation lock. There is no state
directory override or previous-digest override. It returns the shared profile-change
plan, unchanged result or blocking reason; it does not apply the plan. The lock needs
write access to the metadata directory. Unknown or missing state blocks preview.

`tests/cli.test.ts` compares the compiled CLI with the shared preview from an
empty environment. Run `scripts/check-folder-preview.sh /absolute/path/to/compiled-cli`
for both languages, unowned and edited files, symlinks, invalid input and
preservation of unrelated files. Only Linux is accepted as the execution OS.

## Native profile transaction fixture smoke

### Development CLI update consumer

The experimental `folder-init` command accepts an absent canonical `--folder` path
and the normal profile choices/JSON. It rejects every existing target, including an
empty directory, and accepts no revision/digest inputs. Successful creation produces
revision 1 using the shared initializer under the `local` workspace preset (no
Machine binding); its fixed axes are therefore `access: local`, `purpose: human`.
`profile-preview` and `profile-update` accept an optional `--preset`: the recorded one
or one the recorded Machine offers as a new choice ([workspace presets](workspace-presets.md#derived-from-the-handover-confirmed-or-explicitly-overridden)),
which for a workstation is only `local`. The
hosted entry is `lazurio machine folder-init` ([machine handover](machine-handover.md)).

Initialization failure retains the partial Folder and is not automatically resumed
or deleted. A second `folder-init` invocation refuses that occupied path.
`folder-resume --folder <fixture>` explicitly completes a recognized initialization
with valid creation receipts, or verifies its completed archive. It rejects all other
options and does not reclaim locks, adopt unrecorded files or repair partial writes.
This is development-only evidence, not completed onboarding: initial crash/repair handling,
native qualification, harness use and signed distribution remain release gates.

`profile-update` takes the same explicit canonical `--folder`, profile choices and
`--expected-revision` as `profile-preview`, but **writes** via the shared `updateProfile`
operation. Preview does not mutate profile state. Update holds one operation lock
through preparation, application and finalization; stale revisions/drift are blocked,
and pending transactions require explicit recovery rather than automatic adoption.
There is no implicit discovery, initialization, migration or installed release here.
Use newly created synthetic fixtures only, not an active daily Lazurio Folder.

The compiled CLI test now covers successful revision 1→2, stale revision refusal,
unchanged selection, missing expected revision and preservation of edited instructions
and unrelated files, with an empty child environment. Exit 0 means completed/unchanged
or preview success, 2 means a blocked plan, and 1 means failure that may require recovery.
Errors do not expose raw paths or profile content. The command is a development API.
Repeated options are rejected before filesystem operations, including identical
values and mixed `--name value` / `--name=value` forms; no last-value-wins target selection.

`profile-resume --folder <canonical fixture> --target-revision <new revision>` now
invokes the shared prepared-update recovery under one lock. Unlike update's expected
old revision, this requires the transaction's target revision (at least 2) before
any remaining replacement. No profile or update options are accepted. It resumes a
valid prepared/partially applied transaction and finalizes it, or verifies the already
completed archive against current active state. A wrong target, changed active file,
incomplete preparation or blocking lock fails without forced repair.

`scripts/smoke-profile-transaction.ts` is an independently reviewed fixture runner,
not the installed CLI. It accepts no paths or arguments and creates/removes only its
own temporary data. Compile with the pinned Bun (`packageManager`):

```sh
bun build scripts/smoke-profile-transaction.ts --compile --target=bun-linux-arm64 --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile dist/profile-transaction-smoke
```

The runner exercises interrupted preparation, application and finalization, forward
resume, unchanged profiles, manual edits and unrelated files. It does not qualify
an installation or simulate power loss.

### Native Linux CLI Folder lifecycle

`scripts/check-folder-lifecycle.sh` accepts one absolute standalone CLI binary path,
creates its own temporary fixture and invokes the binary with an empty environment.
It checks fresh initialization, existing-target refusal, profile update, stale revision
refusal, no-op, completed-archive verification and manual-edit preservation, including
synthetic Organization and Personalspace files. It cleans up only its own fixture.
