# Content synchronization

Status: **accepted direction of Matěj (2026-09-19). Installation of absent content
is implemented (2026-10-04, [F9 addendum](decisions.md#addendum-of-2026-10-04-content-installation-the-personalspace-and-the-presets),
root decision 0188). Synchronization of existing repositories is implemented
(2026-10-24, [F9 amendment](decisions.md#amendment-of-2026-10-24-the-launchpad-keeps-primary-checkouts-on-their-published-branch),
root decision 0212 points 2 and 4; its callers extended by the [second amendment
of that day](decisions.md#second-amendment-of-2026-10-24-one-lazurio-update-composes-content-builds-and-lazurio-itself), points 3, 4 and 7):** the installed Launchpad
fast-forwards the clean primary checkouts of the Organizations an Environment holds at
its start and then every hour (root decision 0212 point 4), within the build sweep it already
runs, and `lazurio organization sync` runs the same core explicitly ([Synchronization](#synchronization--implemented-2026-10-24)).
Declared data mounts are included when clean. `lazurio organization install`,
`lazurio personalspace install` and the Launchpad's `/api/content*` routes materialize
absent repositories as described in [Installation](#installation--implemented-2026-10-04);
since [F9's addendum of 2026-11-01](decisions.md#addendum-of-2026-11-01-a-synchronization-clones-a-declared-module-once-it-is-readable)
synchronization also clones a declared module or data mount that is absent once this
Environment's identity can read it ([Synchronization](#synchronization--implemented-2026-10-24)), and since
[F72](decisions.md#f72--a-module-whose-access-proved-to-have-ended-leaves-the-environment)
it removes a module or data mount whose access proved to have ended on a Work Environment
with an assigned person ([Access ended](#access-ended--decided-2026-11-06)). This document is the contract for both operations and for
their separation from product update. See
[decision F9](decisions.md#f9--update-lazurio-and-synchronize-content-are-separate-operations).

## Two operations, two cores, one `lazurio update`

| | Update Lazurio | Synchronize content |
| --- | --- | --- |
| Subject | Installed product bytes | Organization repositories declared by an Organization |
| Contract | [Product update](update.md) | This document |
| Entry | `lazurio update --version`, the pill; and the last part of `lazurio update` and Aktualizovat | `lazurio organization sync`, the Launchpad's hourly round, the Open of one module and Apps' Zkontrolovat přístupy; and the first part of `lazurio update` and Aktualizovat |
| Lock | Product activation exclusion | Per-Folder content exclusion |
| Outcome | Selected version, or preserved previous version with a reason | Per-repository result list |

*Amended on 2026-10-24 ([F9's second amendment](decisions.md#second-amendment-of-2026-10-24-one-lazurio-update-composes-content-builds-and-lazurio-itself), root decision 0212 point 3).*
One `lazurio update` (and Nová karta's Aktualizovat, which runs the same composition)
runs both: the content first, then the Bun the moved modules pin, the builds of what
changed, then Lazurio itself
([product update, One `lazurio update`](update.md#one-lazurio-update-content-tools-builds-and-lazurio-itself)).
The two cores stay separate: each keeps its own lock and outcome, neither core starts the
other, and a failure of one never blocks or implies the other; the command reports each
part's items. Product update must never clone a repository, create a stash, switch a
branch, regenerate preferences, upgrade tools or run a data migration. Content
synchronization must never select, download or activate a product version, and the
Launchpad's own synchronization in the background never updates Lazurio.

## When it runs

*Amended on 2026-10-24 ([F9 amendment](decisions.md#amendment-of-2026-10-24-the-launchpad-keeps-primary-checkouts-on-their-published-branch)).*
Synchronization of existing repositories runs in the installed Launchpad at its start
and then every hour (root decision 0212 point 4; one parameter, `contentSyncEveryMs`), inside the
build sweep it already runs every 5 minutes (decision F58 point 7), which then builds
whatever a synchronization brought. It also runs whenever a user or an authorized Task
Agent invokes `lazurio organization sync`, and, since [F9's second amendment](decisions.md#second-amendment-of-2026-10-24-one-lazurio-update-composes-content-builds-and-lazurio-itself)
(root decision 0212 points 3, 4 and 7), at more callers of the same core:

- **`lazurio update`**, which agents run before every task: every Organization the
  Environment holds, as its first part, before the builds and Lazurio itself.
- **Aktualizovat** in Nová karta: the same composition as a job of the Launchpad, with
  progress per repository.
- **The Open of one module.** After the Launchpad answered a person's Start or Open, or the
  gateway's `ensure` of a navigation, that module alone (`repository`: its root first,
  then it and its data mounts) in the background, never before the answer: the current
  build opens at once, and the build watcher builds and swaps what the synchronization
  brought. At most once per module in 5 minutes (`openSyncEveryMs`), never for a module
  whose checkout or Organization root the last round left blocked (the hourly round tries
  those again), and nowhere the Environment keeps no content (`createOpenSync` in
  `src/content/open-sync.ts`).
- **Zkontrolovat přístupy** in Apps ([F36's addendum of
  2026-11-05](decisions.md#f36-addendum-of-2026-11-05-a-new-module-explains-itself-a-member-asks-the-organization-admin-access-is-checked-at-once)):
  that Organization alone, now, on a person's press; a run under way holds the content lock
  and the press answers so. Never on a Team Environment, whose synchronization clones
  nothing, or a public one.

Nothing else synchronizes: no first render, status request, health check, login,
`lazurio update --version` or installation fetches anything. Of an absent repository,
only a readable, not restricted workspace module, root-level application or data mount is
cloned by a synchronization (*amended on 2026-11-01*, [F9's addendum](decisions.md#addendum-of-2026-11-01-a-synchronization-clones-a-declared-module-once-it-is-readable));
everything else stays the explicit installation. Read-only inspection (the doctor, a module's page) reports the
last recorded answer; it fetches nothing.

## Hierarchy

1. Synchronize the Organization root repository.
2. Re-read the Organization manifest from the resulting commit. Children are taken
   from this fresh declaration, never from a manifest read before step 1.
3. Process the declared children: managed Organization-level repositories and
   workspace modules (for synchronization: workspace modules, the root-level
   applications and their declared data mounts, below).

A failed or blocked root stops that Organization: its children are not processed from
a stale declaration. A failed or blocked child is reported individually; healthy
siblings continue. One invalid slot is a quarantine, not a global failure.

## Materialization of an absent repository

1. Validate the owner boundary: the destination is the exact declared path inside the
   selected Organization, contained, not a link, and under the expected custody.
2. Check provider rights for the exact repository through the intended identity.
3. Clone into a temporary sibling of the destination on the same filesystem.
4. Verify the clone: expected remote identity, expected branch and inspected commit.
5. Publish into the **absent** destination with a no-replace rename.

An occupied destination is never disposable. A directory that exists but is not the
expected repository is reported and left untouched; it is not moved, merged, emptied
or overwritten. An interrupted materialization leaves only its own temporary sibling,
which only the same operation kind may remove after recognizing it as its own.

## Existing repositories

Fetch, then fast-forward the default branch (a data mount's declared branch) to the
exact commit that was inspected after the fetch. The operation changes a checkout only
when all of these hold: clean tracked and untracked state, the expected branch, no
operation in progress (merge, rebase, cherry-pick, revert, bisect, am) and a strict
fast-forward relation. Implemented on 2026-10-24: [Synchronization](#synchronization--implemented-2026-10-24).

**Dirty or wrong-branch checkouts block by default.** Synchronization reports the
exact repository and reason and changes nothing in it. It does not create a recovery
stash, does not switch branches and does not reset. The one exception is a copy whose
access proved to have ended ([Access ended](#access-ended--decided-2026-11-06)): unsaved
work does not keep it.

This is a deliberate change from the legacy engine, which stores dirty work in a
recovery stash and returns the checkout to `main`. Preserved bytes in a stash still
interrupt active work, and on a team workspace the interrupted user is not the one
who clicked. Preserving work aside is a separate, explicit operation on one named
repository, never a side effect of synchronization. Upstream decision 0129 describes
the legacy behaviour; aligning it is a [required upstream
amendment](decisions.md#required-amendments-before-production-implementation).

Divergence (ahead or diverged default branch) and unsafe detached state are blocked.
Synchronization never resets, rebases or merges to resolve them; resolution belongs
to the user or Task Agent with that repository's context.

## Outside generic synchronization

Following the exclusions of upstream decision 0129, these are never synchronized,
materialized or inspected for cleanliness by this operation:

- Production Space repositories, which keep their own branch and release models;
- `infra` and every other slot that is neither a module nor a module's data mount;
- Personalspace, which is private to its Owner and absent from
  Organization-owned Machines;
- worktrees, including task and pull-request worktrees of any repository;
- repository databases other than a module's declared data mount.

*Amended on 2026-10-24:* a module's declared data mount (`materialization:
"repository_db_mount"` at `mission-control/db` or `workspace/<module>/db`) is
synchronized like a module, on its declared `git.branch`, but only when clean. A data
app's drafts live in its working tree, so a draft makes the checkout dirty and leaves it
untouched; its publication stays the application's own contract.

Installation (below) is a different operation with its own rules: since decision F33
(1.1 point 4) it materializes absent Production Space repositories, and since the F9
addendum of 2026-10-04 it materializes the Personalspace on the two kinds of
Environment that hold one. Neither is ever fetched, fast-forwarded or prepared by it.
Since the B7 amendment of 2026-10-17 it also materializes the declared data mount
(`repository_db_mount`) of a module that is there after the same install, on its
declared branch, and never fetches or changes one that exists; worktrees stay outside
it.

## Identity and rights

Rights are checked at the operation boundary through the identity the workspace is
meant to use, as selected by its [workspace preset](workspace-presets.md):

- private workspace or local Machine: the user's own provider sign-in;
- team workspace: the brokered Organization identity, one short-lived
  repository-scoped token per operation. Content installation itself is the hosting's
  there (`prepared-by-hosting`); a module's own data mount is provided at its start
  through the brokered `gh` with the repository named in `GH_REPO`, and cloned with
  git's configured credential helper, which the hosting points at the same broker
  (B7 amendment of 2026-10-18, #488).

Denied, revoked or unavailable access stops that repository's operation and preserves
local content, unless the access proved to have ended on an Environment where a copy
goes ([Access ended](#access-ended--decided-2026-11-06)). Synchronization never substitutes another identity, reuses a peer's
credential or treats a present checkout as proof of access. GitHub stays the authority.

## One assigned Organization before a handoff

Ask for the Organization or work link if the target is unclear. Use the
assigned network ID `<machine>.<zone>` for the whole handoff. The runtime
DNS zone, `owner.organization_key` and GitHub login can all differ. Neither
the key nor the login is a fallback for the zone.

1. In Personal, run `lazurio organization target studio.acornco --json`.
   Only the selected peer is probed. The response is just
   `{"environmentId":"…"}`, the linked T3 ID.
2. Use that T3 ID with the existing linked transport. Send the original
   network ID, task, limits and requested result. Reachability alone cannot
   prove delivery.
3. In Work, run `lazurio organization instructions studio.acornco --json`. Use the
   returned `directory` under `organizations/` and apply the returned `rules`
   directly. Follow the relevant local procedure before selecting data.
   Keep the response in Work and return only the necessary result and safe
   evidence. For just the path, `lazurio organization directory studio.acornco --json`
   returns only `{"directory":"…"}`. Both require the assigned operator's
   live GitHub ID, membership, read permission, both immutable IDs and tracked
   local `AGENTS.md`. A path grants no access.

The short form `acornco` matches a runtime zone case-insensitively.
Personal requires a unique assignment or an explicit selection such as
`target acornco --environment studio.acornco`. Work can check a zone
against itself but cannot use it to distinguish two destinations there.
Use the full, lowercase ID for a specific Environment. Never derive it from
a repository name, path or Organization alias.

Work checks the machine name and the exact `<zone>-<machine>` ID in its
fresh managed handover. This avoids guessing where a hyphenated name
starts. A declared T3 origin must match the exact network ID. An older
handover can omit the entry, but missing or conflicting machine identity
stops lookup. A live target must also name the same machine and runtime
zone in `target.machine` and `target.organization` and have kind `work`.
A Team Environment cannot receive this handoff.

### Assignment and transport

Each side checks its own current [link authority](t3-links.md) before and
after network checks. A changed handover stops the operation.

- With `access_service`, only live answers for the assigned edge count.
  Work also checks the owner ID, source GitHub ID, generation and lease.
  Outages, stale leases and revocation never enable a handover fallback.
- Without the service, only a direct, non-Auth assignment in the root-managed
  handover qualifies. Personal requires a named assigned outbound Work peer
  with pinned host keys. Work requires a named operator with a GitHub ID and
  exactly one inbound Personal peer. It checks the handover again before
  returning the rules. T3 handles admission of the actual sender. These
  commands do not authenticate a remote session or compare accounts across
  machines.

Personal checks the enabled managed link against one read-only peer row
before and after probing the public T3 descriptor. Origin, peer ID and
creation must match. The fenced, error-free row must be current. T3 can
extend the original expiry past its recorded end. A shorter expiry or a
decrease during the probe fails. The descriptor must confirm the peer,
`linkFence` and `mcpModeLimitHeader`. T3 permits Work or an omitted tier
during upgrades. When present, both inbound flags (`linkClientPairing` and
`peerLinkPairingCodes`) must be true. If T3 cannot classify the target,
it omits the tier and sets both flags to false. The outbound `peerLinks`
flag does not establish inbound availability. Missing WAL files or an
incompatible schema stop lookup.
No session, pairing or setting change is needed.

### How the location is verified

Under the content lock, sync first resolves scope, including a possible
owner rename. A request rejected as outside this Environment leaves the
assigned Organization's record intact. An admitted run retires the previous
record before updating content. Failure to remove the record stops sync.
Changing the lock timestamp invalidates the proof. If that fails, sync
tries an atomic rename. If storage denies all three operations, sync cannot
persist the invalidation and stops before changing content.

A handover pin always wins, including refusal on mismatch. Without a pin,
the verified canonical declaration at the original commit, the live GitHub
repository and the proposed commit must agree on both immutable IDs before
fast-forwarding. A replacement with the same name and history fails on
every retry. Only the direct handover path can omit the owner ID and then
the owner login must match exactly apart from case. No rename is inferred.
An unverified legacy declaration cannot issue a location.

Sync checks the final commit, origin, declarations, alias conflicts and
tracked rules. Without a pin it also requires one [verified published
root](#where-the-root-repository-is) among at most 1,000 readable,
non-archived repositories of this Organization. It always reads that root.
The previous scan of other repositories is reusable only with a matching
digest of their names, GitHub IDs, default branches and commit IDs. The
digest grants no access. A changed set or unavailable snapshot requires
the full scan. An incomplete scan, ambiguity or a snapshot that changes
during the scan leaves no location.

For N repositories, one snapshot takes up to ceil((N − 1) / 50) GitHub
GraphQL requests. These counts exclude identity, access and Git operations.

| Unpinned operation | Paginated lists | Snapshots | Published declarations |
| --- | ---: | ---: | ---: |
| First sync with stable snapshots | 1 | 2 | N |
| Repeat sync or module open, unchanged competitors | 1 | 1 | 1 |
| Targeted Work lookup | 0 | 0 | 1 |

Lookup never scans the catalog, refreshes the checkout or accepts a Folder
override or export. It reads only the selected root after admission and checks
the rule bytes against their published Git blob. A later alias edit elsewhere
cannot redirect a lookup. Local custody assumes stable operator-owned paths
without a hostile process acting as the same OS user. Unsupported profiles,
outages and missing evidence stop the dependent step. Invalid input exits
with 2, refusal with 1 and only a reason code on stderr. List and catalog
API responses are unchanged.

Run `bun test tests/organization-route.test.ts tests/content-sync-rename.test.ts tests/content-github.test.ts`
with the pinned Bun version on Linux. Fixtures use local Git remotes, a
temporary peer database and simulated service responses. They do not perform
a live handoff.

## After content changes

Dependency preparation follows a successful content change through the module
contract ([module adoption](module-adoption.md)); it is the module's declared
preparation, invoked explicitly, not a hidden step of synchronization. Changing
dependencies beneath a running application is unsafe: synchronization and preparation
share the dependency owner's coordination boundary with
[OS-owned applications](module-adoption.md#application-lifetime--implemented-for-linux-session-scoped-on-macos),
and a running application blocks preparation of its own tree rather than being
stopped implicitly.

Synchronization never stops, starts or prepares an application (2026-10-24). A built
app follows its fast-forwarded checkout through decision F58: the Launchpad's watch and
sweep build the new commit in the background and swap a static app's served build, or
restart an app's own server (`start_script`) after its build (F58's addendum (2) of
2026-10-21). **Known limit:** a development run from `main` (an app without
`build_output` or `start_script`, or `--dev`) keeps running on the new source beneath it
until it sleeps or is stopped; its next start runs the start-time step. Every app is to
be converted to a build anyway.

## Results

Each repository returns exactly one of `materialized`, `fast-forwarded`, `current`,
`blocked` (dirty, wrong-branch, diverged, detached, operation in progress, occupied
destination), `denied`, `unavailable` or `failed`, with locale-neutral reason codes.
Synchronization adds `absent` (declared, not in the Folder and not cloned by it: this
identity cannot read it, `repository-denied`, or it is restricted, below a module that is
not here, or on a Team Environment; `access-ended` in the run that removed its copy) and
answers `blocked` with `dirty`, `wrong-branch`, `ahead`, `diverged`, `detached`,
`operation-in-progress` or `unexpected-checkout`.
CLI and Launchpad invoke the same use case and return equivalent results.

## Synchronization — implemented 2026-10-24

Matěj's decision of 2026-10-24 (root decision
0212 points 2 and 4; [F9 amendment](decisions.md#amendment-of-2026-10-24-the-launchpad-keeps-primary-checkouts-on-their-published-branch);
Lazurio/LazurioPlatform#281). One core, `syncContent` in `src/content/sync.ts`, for the
Launchpad's sweep and for `lazurio organization sync`.

**Which Organizations, through which identity.** Those the Environment's content holds
(`contentScope`): a workstation's Organizations, a work or Automated Environment's
handover Organization; a personal Remote Environment none. A Team Environment, whose
content the hosting prepared, keeps its handover's Organization through git's configured
credential helper, which the hosting points at the broker (one short-lived token per
call). A workstation and a work Environment read with the person's own git and SSH
configuration, with gh as github.com's HTTPS helper as a clone has it. A public
Environment reads exactly `https://github.com/<owner>/<repository>.git` with the
isolated git of anonymous installation (`anonymousGitEnvironment`, HTTPS only; the
checkout's own credential helpers, extra headers and SSH command are reset). The
Personalspace is never synchronized.

**Hierarchy.** The root (`organizations/<directory>`, a checkout of a repository of the
Organization's login, on `main`) first; a root that does not end current or
fast-forwarded stops its Organization. Then, from the root's declaration as it is after
that, its workspace modules and root-level applications (`mission-control`,
`design-system`) on `main` and their declared data mounts on their declared branch,
those with a GitHub remote, four at a time, or eight over the run's one SSH connection
(below). A child's answer never stops its siblings.
*Amended on 2026-10-31 ([F67](decisions.md#f67--guest-modules-another-organizations-module-in-the-hosts-workspace-kept-current-never-run)):*
a shared Module of another Organization (`workspace/<Home>_GEN3/<module>`, in a GEN4 root `workspace/<Home>_GEN4/<module>`)
and its data mount are workspace children like any other, through the same identity and rules.

**Per repository** (`syncCheckout`), never interactive (`GIT_TERMINAL_PROMPT=0`, no
askpass, SSH with `BatchMode=yes` added to the person's own SSH command) and bounded to
about a minute:

1. The place: a primary checkout (not a linked worktree) of the declared repository, or
   `unexpected-checkout`; nothing there, or an empty directory, is `absent`.
2. A partial clone (a promisor remote or `extensions.partialClone` in its configuration)
   is `blocked` (`unexpected-checkout`) before anything else is read: its reads would fetch
   missing objects implicitly through the remote's upload-pack, and Git before 2.44 cannot
   turn that off (`GIT_NO_LAZY_FETCH`, which its status, object and ancestry reads set anyway). Installation never
   makes one.
3. Local state, without Git's optional index refresh and never through the checkout's own
   `core.fsmonitor` program (every Git command of a synchronization runs with it off): an operation under way
   (`MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`, `rebase-merge`,
   `rebase-apply`, `sequencer`), then a detached `HEAD`, another branch, tracked or
   untracked changes: `blocked`, before anything is asked of the network.
4. One `git ls-remote` of the branch (cheap where a credential helper mints a token per
   call). Equal to `HEAD`: `current`, nothing fetched. Known here as an ancestor of
   `HEAD` or unrelated to it: `ahead` or `diverged`, nothing fetched.
5. Otherwise one fetch of that branch into `refs/remotes/origin/<branch>` (no tags,
   submodules or `FETCH_HEAD`), the local state checked again, and a strict
   fast-forward (`git merge --ff-only` with hooks, fsmonitor, autostash, submodule recursion
   and background maintenance off) to exactly the fetched commit: `fast-forwarded` with
   `from` and `to`. A fetch that shows divergence leaves only the remote-tracking ref
   moved.

**One connection.** A run that reads with the person's own SSH and asks about more than one
repository can use the first eligible connection to `git@github.com` as an OpenSSH master
(`src/content/ssh-connection.ts`). Before opening it and before each later `ls-remote` or
`fetch` that could use it, the run asks `ssh -G -o BatchMode=yes git@github.com` in that
checkout. A `Match exec` rule can select a different key or destination by directory.
Only an exact match of the entire effective configuration permits another session.
The comparison stays in memory. An unreadable or different configuration sends that
command over its own connection and leaves the master available to other checkouts.

The socket is in a directory of this run alone
(`/tmp/lazurio-ssh-*`, mode 0700; a socket's path is limited to 104 bytes on macOS). The
master stays in the foreground below a small shell that holds a pipe from the run's
process: when that process ends, also when it is killed, the shell removes the directory
and ends its own process group.

Opening the master is the first repository's own sign-in: refused or unanswered, that is
its answer. After that the connection is a shortcut and never an answer: a command that
fails over it is asked again over a connection of its own, at most four at once, and only
that answer counts, so a broken connection is never `repository-denied` or any other
answer about a repository. Only the checkout that opened it takes a failure from it: GitHub's own
`Repository not found`, and the loss of the connection (`remote-unavailable`). So a key that asks for a touch or a confirmation
is asked for at most as often as with a connection per repository, normally once.

Nothing is shared on Windows, with an explicit `GIT_SSH_COMMAND`, `GIT_SSH` or
`core.sshCommand` (even `git config --global core.sshCommand ssh` turns it off), for an
origin that does not lead exactly to `git@github.com`, or when the master cannot be made.
The person's own `ControlPath`, `ControlMaster` and `ForkAfterAuthentication` take precedence.
Some settings can depend on the directory even when their text is identical. Relative
key, agent or host file paths and helpers such as `ProxyCommand`, `ProxyJump` and
`KnownHostsCommand` therefore keep their own connections. An external security key
provider also keeps connections separate. Some OpenSSH builds report the default
`$SSH_SK_PROVIDER` before expanding it. When that variable is absent from the SSH
process environment, OpenSSH disables the provider and sharing remains possible.
F70's routes between Environments keep refusing shared connections.

**An absent repository** (*amended on 2026-11-01*, [F9's addendum](decisions.md#addendum-of-2026-11-01-a-synchronization-clones-a-declared-module-once-it-is-readable)):
nothing at the place (for a data mount, nothing or an empty directory) is cloned by
installation's `provideRepository` when the slot is not restricted, the Environment is not
a Team Environment (public or not) and, for a data mount, this run verified its module's
primary checkout of the declared repository and read its remote (not one blocked by its
own state): GitHub is asked once,
the clone goes to a temporary sibling on the declared branch and is published by a
no-replace rename. `materialized` with `to` when it is; `absent` with `repository-denied`
when this identity cannot read it, quietly (no doctor warning: the module's check is the
note `skipped module-not-shared`, issue #946; `since` kept), and asked
again at the next round. Modules run before data mounts, so both arrive in one run.

GitHub refusing the identity (`repository-denied`), the network or GitHub not answering
in time (`remote-unavailable`), a missing branch (`remote-branch-missing`) and any other
failure leave the checkout as it is.

**One at a time.** The run holds the Folder's content lock; while an installation holds
it the sweep's round is `busy` and changes nothing, and the next sweep tries again.

**The record.** The last answer per repository (with `since` for a lasting non-current
answer) is written whole, by a rename, beside the content lock in the install base:
`<base>/content/sync-<digest of the Folder>.json`. An answer and each step of its
repository name the repository as declared (`repository`, `<owner>/<name>`: a slot's
remote, the root's `root_repository.locator`, which is read from its checkout before it
is synchronized) and where it belongs, from the slots: a data mount its Module (`parent`), a
shared Module and its data mount their home Organization (`home`) and slot slug
(`module`), as `lazurio update --json` carries them
([update](update.md#one-lazurio-update-content-tools-builds-and-lazurio-itself), F67's
addendum of 2026-11-21). A run for one Organization replaces
only that Organization's entries. The doctor's `content-sync` check reads it: a warning
per blocked checkout (`sync-dirty`, `sync-wrong-branch`, …) and per one denied,
unavailable or failed for a day (`sync-denied`, `sync-unavailable`, `sync-failed`),
never for a checkout that is only behind. A module's status answer carries
`sync: {result: "blocked", reason}` for its own checkout, and its page says one line in
words: "Tento modul se sám neaktualizuje, protože jeho hlavní verze má rozpracované
změny." (dirty, ahead, diverged, an operation) or "… je na jiné větvi." (another branch,
detached).

**The surfaces.** `lazurio organization sync [<github-login>] [--folder <Folder>]
[--json]`: one line per repository, then the result (with `--json` one line
`{kind: "content-sync", at, organizations, entries}`); exit 0 when every repository is
current, fast-forwarded, materialized or absent, 1 otherwise (also `content-busy` and an Organization
the Folder does not hold, `organization-missing`), 2 usage or not on this Environment.
The Launchpad runs it only when installed (`launchpad --base`), with that base's
content lock, at its first sweep and then at the first sweep an hour
after the last run started; a development run without a base never synchronizes.

**One repository, and progress.** `syncContent` takes one repository within its
Organization (`repository`, a path relative to the root: its root is still synchronized
first, then that module and its data mounts, and only those entries of the record are
replaced) and an `onProgress` listener that hears `checking`, `fetching` and
`fast-forwarding` (each with `to`, the commit the remote names) and `done` with the
answer for each repository as it happens. The Open of one module uses the first;
`lazurio update` and Aktualizovat the second ([When it runs](#when-it-runs)).

**After a GitHub rename (#1281).** A rename changes an Organization's login; its id and its
repositories' ids stay. GitHub redirects the old `<owner>/<name>` until someone takes the old
login and creates a repository of the same name, so a login alone never proves anything here.
- *Origins.* A checkout whose origin names another owner than expected is pointed to the
  declared repository (the root: its own name under the login the Organization is kept under)
  only when GitHub answers the origin and the declared path with the same repository id; the
  URL keeps its form (SSH or HTTPS) and the entry records `origin: {from, to}`. Any other answer
  stays `unexpected-checkout`. The origin changes before the checkout's own state is looked at,
  so a push from a blocked checkout never goes to a namesake.
- *Which Organization.* A Work Environment keeps its handover's Organization by its login, and
  by its id where the handover names one (`owner.organization_id`): a root that declares that id
  in `forge_binding.organization_id` is kept under the login GitHub answers for its repository.
  Without the id in the handover, a root that declares another login which GitHub confirms for
  the root's repository with the declared Organization id is `blocked`
  `organization-renamed` on the root's entry, and nothing changes until the Environment's
  update; so is a root that still declares the earlier login while GitHub answers its repository
  under the handover's new one. A root whose origin GitHub answers under an Organization of
  another id than the root declares, or whose declared id contradicts the handover's, is
  `unexpected-checkout`: someone else holds that login, or it is another Organization. A
  synchronization named by the new login (Apps' access check, a module's Open) runs once the id
  proves the root is the handover's. A root that declares an id is read only after GitHub names
  its origin's owner by that id: when GitHub gives no such answer, the root is `unavailable`
  `owner-unverified` and untouched, because git may still reach a namesake; so is a root whose
  checkout could not be read for that check. The root is then synchronized only from exactly the origin
  GitHub answered for; any other origin only when GitHub answers it with that same repository id.
- *The handover.* `machine folder-refresh` records a new Owner login as the same Environment only
  when the recorded binding and the handover name the same Organization id (`owner-renamed`);
  the id itself is no part of the identity, yet once recorded it must be named again: a handover
  with no id or another one under the same login is another Machine (`sameMachine`). A Folder that records an id takes no other
  correction: a missing or contradicting live id is another Owner, whatever its
  `organization_key` says.
- *The other readers of the Organization* (#1287): content status (`/api/content`), Organization
  settings, Composio's organization rule and the Organization tools select the handover's
  Organization by the same id rule (`selectOwnerOrganization`, `organizationsOf`): under another
  login by the same `forge_binding.organization_id`, never against another id. Without the id in
  the handover they select by login as before.
- *Installation.* `accountAccess` takes a root GitHub answers under another login as this
  Organization's when a root of the Folder declares one of the two logins with that
  Organization's id.

## Access ended — decided 2026-11-06

Matěj's decision of 2026-11-06 ([root decision 0232](decision-register.md#0232--access-to-a-module-has-levels-an-organization-admin-locks-a-module-and-a-lost-grant-removes-the-environments-copy),
[F72](decisions.md#f72--a-module-whose-access-proved-to-have-ended-leaves-the-environment)):
when access to a module has ended, its copy leaves the Environment, always, with its
unsaved work. "Always" means no exception for unsaved work, never a removal on a doubt:
deleting cannot be undone, so a copy goes only on proof. `src/content/access-ended.ts`.

**The rule.** A copy goes when two synchronizations in a row, at least 30 minutes apart
(`removalConfirmAfterMs`), each proved all of this:

1. The identity: `gh`'s viewer is the person the handover names, by their immutable
   GitHub id.
2. The token: GitHub names the scope `repo` for it (`X-OAuth-Scopes` of `GET /user`), which
   reaches every repository the person may read. A fine-grained token or a GitHub App's
   user token may be limited to chosen repositories: it names the person, reads the root
   and answers 404 for a module the person may read, and it has no such header, so it
   never proves anything and the copy stays.
3. The control: in the same run that identity reads the Organization's root repository
   through GitHub's API, and a private repository of the same owner: the root when it is
   private, else another repository the root declares. A public root proves nothing: a
   token whose single sign-on for the Organization is missing or expired reads it and
   answers 404 for every private repository. No such repository answers: no proof.
4. The answer: GitHub's API answers 404 for the repository, in GitHub's own error body.
   `git ls-remote` is no proof: its refusal may be a key or a helper.

The first proof is recorded on the repository's entry (`removal`: when, the identity, the
repository). A later proof within the 30 minutes keeps it and removes nothing, so a press
of Zkontrolovat přístupy is no second proof. Every other answer in between clears it and
the count starts over: no network, 5xx, a rate limit (403 or 429), an invalid or missing
token (401), a signed-out `gh`, another viewer, a token without `repo`, a public root with no private repository that answers, a root that does not answer or answers
as another owner's, a repository that answers at all, an unreadable answer, a run stopped at
its root. An unreadable record is no proof either. With the hourly round, a copy goes about
an hour after access ended.

**Where.** Only a repository the Organization itself owns, a module or a data mount of a
declared slot, on a Work Environment that names its person
(`hosted-organization-personal` with an `operator` assignment that has a GitHub id). Never
the Organization's root, the Personalspace, anything no slot declares, `productionspace/`
or `infra`, and never on the person's own computer (`local`).

| Not removed | Why |
| --- | --- |
| A shared Module of another Organization (F67) | The root's answer proves nothing about another owner's repository, so a refusal cannot be told from a token that lost that Organization. It stays hidden in Apps and is never run |
| A Team Environment | Its content is the hosting's, and its answers come from a broker, not from GitHub |
| A Henry Environment, Server services | gh signs in as Henry's account or the Organization's app, and the handover records no id to prove it against |
| A public Environment | It has no identity |

**The removal.** Under the content lock, the module's apps stop first through `retire`
(for a data mount, those of its module) and its builds in the account's cache go, since
they hold its content. `retire` answers yes only when it is certain that nothing of the
module runs: the module's declaration was read (an unreadable one lists no apps in the
catalog, which is not knowing none), each app stopped, the service manager listed what runs
and everything it listed is another module's. Anything else keeps the copy, and the proof,
for a later run. Every step from the Folder down to the slot must be a real directory, and
the checkout is proved once more as the primary checkout of exactly this repository. Then
the exact operation goes into a journal file beside the record, the checkout is renamed
beside itself, so nothing half-deleted looks like a checkout, and deleted. A later run
finishes only what a journal entry names, of this Folder, with its exact name and with
no link above it; a directory that only looks like a removal is never touched, and a
journal that does not hold stays with nothing deleted. Its linked worktrees below the slot go with it. One
registered outside the slot is never touched and is counted in the trace. A module's
data mount below it goes with it.

**After it.** The slot stays declared and is `absent` (`access-ended` in that run,
`repository-denied` after). The entry keeps `removed` (when, the repository, the commit,
whether its primary checkout held uncommitted changes, its worktrees) while the slot stays absent, and a later
clone ends it. Access given back clones the module afresh. Zkontrolovat přístupy says
for a week which modules left, and `lazurio organization sync` prints `removal-pending` at
a first proof.

**Known limits.** GitHub does not tell a deleted repository from a refused one: a
repository deleted on GitHub counts as access ended. A person who left the Organization no
longer reads its root, so nothing proves anything and their copies stay until the
Organization Admin reassigns the Environment. The same holds where the root is public and the last private
repository this identity could read is the one that went. An agent working in the copy at that moment loses its
directory.

## Installation — implemented 2026-10-04

Matěj's decision of 2026-10-04 (root decision 0188, [F9 addendum](decisions.md#addendum-of-2026-10-04-content-installation-the-personalspace-and-the-presets)):
an Environment's content is put into its Folder by one explicit operation, through the
same core from the CLI and the Launchpad (`src/content/`). It materializes what is
absent and leaves everything present as it is; it never fetches, switches, resets or
stashes, never runs implicitly (no start, health check, status read, login or product
update triggers it) and never touches the installed product.

### What an Environment holds

The content follows the Environment's kind, which is the Folder's recorded preset
(`derivePreset` derives it from the handover; `src/content/model.ts` `contentScope`):

| Environment | Preset | Content |
| --- | --- | --- |
| The user's own computer | `local` | Its Organizations and the Personalspace |
| Personal Remote Environment | `hosted-personal` | Only the user's Personalspace, never an Organization repository; gh must work as the handover's owner (`github-identity-mismatch`) |
| Work Environment of one user, Automated Environment | `hosted-organization-personal`, `hosted-organization-steward` | Only the Organization of its handover (`owner.organization`), never a Personalspace |
| Team Environment | `hosted-organization-team` | Prepared by the hosting (Machines); the operation answers `prepared-by-hosting` and does nothing |
| Public Environment (`entry.audience` `public`) | any | Only the Organization of its handover, read anonymously as a Module Reader ([below](#a-public-environment-anonymous-reading)); never a Personalspace |

The Automated Environment uses the ordinary explicit installation under its
signed-in account of the Organization's Henry (F9 amendment of 2026-10-12). Its preset describes the
working arrangement and responsible user; it does not require a hosting archive,
prove a Module Maintainer role, or grant repository access. Its repositories are ordinary
Git clones, including tracked internal symlinks. CLI and Settings → This Environment
use this same core; the content response owns UI availability. Since [F27's addendum
of 2026-10-30](decisions.md#addendum-2026-10-30-matěj-the-automated-environment-has-the-onboarding-of-a-work-environment)
Začínáme offers and starts it there too, as on a work Environment: after the AI and
Henry's GitHub account, by itself in an open Launchpad view that saw one of them arrive,
and the install route refuses `ai-missing` while the AI is provably missing.

A request for an item the kind never holds is refused as a whole
(`not-for-this-environment`). The identity is gh's sign-in on this Environment, found
on the user's PATH and run with the user's home, as the Launchpad's other GitHub
reads run it; git is the user's own git with their configuration, and for an HTTPS
remote gets gh as its credential helper (`gh auth git-credential`), as `gh repo clone`
does. No token is read, passed on or printed.

### An Organization

Steps, in this fixed order: `access`, `root`, `modules`, `preparation`, `check`.

1. **access** — gh's account, then the root repository (below), then GitHub's answer
   for it through that account: it must exist, be readable and belong to the login.
   Then the user's **live role** in the Organization (review of root decision 0188,
   as the resident `lazurio organization install --role builder|steward` scopes it,
   and the Module Reader of decision F9's addendum of 2026-10-05),
   which GitHub must confirm through the same account before anything is cloned. The
   roles carry the names and identifiers of root decision 0234. Below the Organization
   Admin they are the Module role on the Organization's root repository, the one
   repository the scope is read from; a Module's own repository may give the same person
   another Module role. They map to GitHub's answers as root decision 0232 maps a
   repository's permission:

   | Role | Identifier | GitHub confirms it by |
   | --- | --- | --- |
   | Organization Owner | `organization-owner` | active GitHub Organization ownership (membership role `admin`). This installation scope grants no administrative standing or Environment entry. |
   | Module Maintainer | `module-maintainer` | `maintain` on the root repository (the grant `module-maintainer.ts` reads), or `write` on it where it cannot have branch rules |
   | Module Contributor | `module-contributor` | `write` on it where it can have branch rules, or where GitHub does not say (the resident's `builder` gate reads WRITE) |
   | Module Reader | `module-reader` | `read` or `triage` on it together with an active membership (any role, not pending) |

   Whether the root can have branch rules is its own answer, asked only where the role
   depends on it (for `write`, and for `write` or more when `--role module-contributor`
   is asked): a public repository always can; for a private one `GET repos/<owner>/<name>/rulesets`
   answering at all is yes, GitHub's 403 that the plan does not allow it ("Upgrade to
   GitHub Pro or make this repository public") is no, and anything else is unknown. An
   unknown answer names `write` by the lower role, the Module Contributor, so
   `--role module-maintainer` with `write` fails closed there; `--role module-contributor`
   with `write` or more where the root cannot have branch rules is confirmed as the Module
   Maintainer, because the Module Contributor does not exist there. The install scope is
   the same for every Module role.

   A public root answers `read` to every account, so the permission alone names no one
   of the Organization, and an outside collaborator who only reads is not a Module
   Reader. The CLI matches the resident and adds the Module Reader:
   `lazurio organization install <login>` is the Organization Owner's installation (the
   full one) and runs only for a verified Organization Owner;
   `lazurio organization install <login> --role module-contributor|module-maintainer|module-reader`
   is the role-scoped one (anyone may choose a narrower role GitHub confirms);
   `--role admin` and `--role organization-admin` do not exist. The former values
   `builder`, `steward` and `reader` are deprecated aliases of `module-contributor`,
   `module-maintainer` and `module-reader` until the option's migration (root decision
   0234): each still installs exactly as its replacement and prints one line on stderr,
   `lazurio: --role builder is deprecated; use --role module-contributor (decision 0234)`,
   so that `--json` output on stdout stays the result only. Any other value is a usage
   error. The resident CLI knows no `--role reader`. The Launchpad picks the form from
   the live role, in the order Organization Owner, Module Maintainer, Module Contributor,
   Module Reader. A role GitHub does not confirm, the bare form for anyone but a
   verified Organization Owner (its failure names the `--role` forms), or a live
   resolution that finds none of the four fails closed with `role-unverified`. The
   confirmed role is the item's `role` in the result and appears in the `access` step's
   detail (`as <login> (module-contributor, restricted slots excluded)`);
   `lazurio organization role <Organization>` prints the same identifiers from the same
   core. For GitHub-backed results, use `organization-owner` in place of
   `organization-admin` and `owners` in place of `admins`. The latter lists visible
   active GitHub Owners regardless of account type. The field is omitted when unavailable or empty.
   `verified` concerns the GitHub result only. `adminStatus: "unverified"` means
   the command cannot determine an appointment, even for an Owner. Never use
   these fields to authorize administrative actions (0245, 0254).
   The role decides scope only, never access, and nothing is
   recorded. A Module Reader's clones are ordinary clones: they are read-only because GitHub
   refuses the account's pushes, and nothing in installation, the product update or
   the doctor asks for write on a repository (pulling a clean checkout with
   `git pull --ff-only` needs read only).
2. **root** — present in the Folder (an Organization of the catalog whose canonical
   manifest binds the login): taken as it is. Absent: cloned into a temporary sibling
   `organizations/.<name>.lazurio-content-<random>/checkout`, verified (the `origin`
   is the expected repository, `HEAD` is `main`, the inspected commit, and the clone's
   own `lazurio.organization.json` resolves, is an Organization, binds the login and
   names exactly this repository in `root_repository`, the same criterion as the
   lookup below; a commit that does not declare itself the root is never published,
   `root-declaration-mismatch`), then published
   to the absent `organizations/<repository name>` with a no-replace rename
   (`renamex_np(RENAME_EXCL)` on macOS, `renameat2(RENAME_NOREPLACE)` on Linux). An
   occupied destination is never touched (`destination-occupied`).
3. **modules** — the children are re-read from the root as it now is: the workspace
   modules, the root-level applications (`mission-control`, `design-system`) and the
   Production Space repositories (decision F33, 1.1 point 4), each with a GitHub
   remote in its slot. A declared data mount (`materialization:
   "repository_db_mount"` at `mission-control/db` or `workspace/<module>/db`) follows
   its module (B7, amended 2026-10-17): materialized on its declared `git.branch`
   (often `v3`) by the same function as the modules when the module is materialized or
   present in this install, `excluded` when it is not; an empty directory at its place
   counts as absent. A shared Module of another Organization
   (`workspace/<Home>_GEN3/<module>`, in a GEN4 root `workspace/<Home>_GEN4/<module>`,
   with `home_organization`, decision F67) and its data
   mount (`…/<module>/db`) are children like a workspace module and its mount, cloned
   with this Environment's identity; a repository it cannot read is `denied` for that
   slot alone. A shared Module is never prepared. A present checkout is reported as for any child (`present`, or
   `blocked` for another repository) and never changed. `infra` and a database slot
   declared otherwise are left out (`excluded`). The role scope comes first: a restricted
   (Organization Owner only, `default_access` `restricted` or `private`) slot and every
   slot below it are in scope only for a verified Organization Owner; for a Module
   Maintainer, Module Contributor or Module Reader they are
   `excluded_by_role_scope` without any provider operation. A slot whose access
   declaration (its own or one above it) is malformed (`classifySlotAccess` →
   `unknown`) is `blocked` (`access-classification-unknown`) for every role, also
   without a provider operation. Each other child is checked through gh
   (`denied` when GitHub answers 404 or no read permission, `unavailable` when it does
   not answer), materialized like the root, or reported `present` (a checkout of the
   same repository) or `blocked` (anything else there). One child's result never
   stops its siblings; unreachable children are reported, not failures of the run.
   Unlike the resident's role gate, a Module Contributor's or Module Maintainer's
   missing WRITE on one child repository does not block the whole install: the role is
   confirmed on the root, and each child is cloned when it can be read. A Module Reader
   gets the same children as a Module Contributor, cloned with read.
4. **preparation** — the declared preparation (`lazurio.preparation`, decision F34)
   of each module this run cloned, through the module core's `prepare` (the same as
   `lazurio module prepare`). Production Space repositories are never prepared. A
   refused preparation (for example `toolchain-missing`) is reported in the step's
   detail and does not fail the run: a start prepares again when the declared check
   fails (F34). Nothing cloned: `skipped`.
5. **check** — the doctor's checks of this Organization in the catalog
   (`catalogChecks`): the Organization must be executable; modules with a reason are
   counted in the detail. A module the install left out by intent (`denied`,
   `excluded_by_role_scope`, `no-repository`) is a note, not a reason (issue #946).

### A public Environment: anonymous reading

A public Environment (root decision 0204, [F55's addendum of
2026-10-17](decisions.md#addendum-of-2026-10-17-a-public-environment-has-no-github-identity))
has no GitHub identity at all: no broker, no App installation token and no user's
sign-in; `gh` is signed out. The recorded entry decides it (`githubIdentity`, the
same rule as the generated texts), whatever the preset, so a Team Environment with the
member is no longer `prepared-by-hosting`. The same five steps run, with these
differences only (`scope.github` `anonymous` in `src/content/model.ts`):

- **access** asks GitHub nothing: no gh account, no repository, membership or
  declaration read. The role is the Module Reader's (`module-reader`; restricted slots
  and what is below them `excluded_by_role_scope`); only `module-reader` (or its
  deprecated alias `reader`) may be asked for, any other role fails closed
  (`role-unverified`), the CLI's bare Organization Owner form included. The root is the
  one the Folder holds, the named `--root`, or the name candidates `<login>/<login>_GEN4`
  and then `<login>/<login>_GEN3` (LZD-0041 G1): the GEN4 candidate is cloned first, and
  when its clone fails or does not declare itself the root, the GEN3 candidate is cloned
  instead; there is no scan, which would read the Organization's listing and one declaration
  per repository through GitHub's unauthenticated API (60 requests an hour per
  address, shared by every visitor of that address). The candidate is verified in the
  clone, as every source is (`root-declaration-mismatch`). The handover names the
  Organization by its lowercase slug, so the root is published under the repository
  name its own verified declaration spells (`root_repository.locator`, which may differ
  from the request by letter case only): `organizations/<Org>_GEN3` as every member's
  install names it, also on a case-sensitive filesystem. The occupied check covers that
  name in any letter case, also when an entry appears while the root is cloned.
  Children keep the paths their slots declare.
- **root** and **modules** clone exactly `https://github.com/<owner>/<repository>.git`
  (anything else fails before any process) with an isolated git: the process gets only
  PATH, a locale and an empty temporary home, with no system, global or XDG configuration
  and nothing injected through the environment (`GIT_CONFIG_*`, `GIT_CONFIG_PARAMETERS`),
  no credential, askpass or SSH helper and HTTPS the only protocol
  (`anonymousGitEnvironment` in `src/content/git.ts`). So no `http.extraHeader`,
  credential helper, `insteadOf` rewrite (to another host or to SSH) or `core.sshCommand`
  of the user, a visitor or this process reaches the clone (review of #472). A
  child is not asked of GitHub before its clone, so one that anonymous Git cannot read
  (private or absent) is reported `failed` (`clone-failed`), not `denied`.
- Nothing is created, generated, granted, committed or pushed: the Personalspace is
  refused (`not-for-this-environment`), and the Organization path has no such step.

Everything else, the temporary sibling, the verification, the no-replace publish,
the preparation and the check, is the same code. Without the member nothing changes.

### The Personalspace

Steps: `find`, `create`, `clone`, `bootstrap` and `push` (the three only when it
creates), `check`; for any other Personalspace `bootstrap` is reported `skipped`
with what it found.

- **Recognition.** The Personalspace of GitHub account `<login>` is
  `<login>/<login>_GEN3` in `personalspace/<login>_GEN3`, the naming the resident
  Lazurio creates (`scripts/create-personalspace.mjs`) and its Launchpad checks
  (folder name, owner and repository must match). It must be private and owned by
  the account (`personalspace-public`, `personalspace-not-owned`). GitHub's
  `template_repository` is **not** the recognition: a Personalspace created before the
  template existed has none (observed on the maintainers' own, 2026-10-04), so a
  template rule would create a second Personalspace for exactly the users who have
  one. The template link is used only as a guard: when `<login>/<login>_GEN3` is
  absent but a repository of the account was created from
  `Lazurio/PersonalspaceTemplate_GEN3` under another name (a renamed repository, a
  login renamed later), nothing is created (`personalspace-elsewhere`) and the user
  decides.
- **Present locally** (exactly one directory in `personalspace/`, the rule the
  catalog reads by): it counts only when it is the account's own Personalspace, as a
  clone would require: the directory is `<login>_GEN3`, its `origin` is
  `<login>/<login>_GEN3`, and GitHub knows that repository as the account's own
  (`personalspace-not-owned`) and private (`personalspace-public`). Then `find` done,
  `clone` skipped, `check`. A checkout of another account, or under another name, is
  `personalspace-foreign`: nothing is touched. `GET /api/content` makes the same
  decision (`verifyPersonalspaceCheckout`): it reports the Personalspace `present` only
  when verified, and otherwise `blocked` with the reason (`personalspace-foreign`,
  `-not-owned`, `-public`, `github-unavailable`, `github-signed-out`,
  `github-identity-mismatch`). So do the catalog, the module lifecycle and Nová karta
  (Lazurio/LazurioPlatform#186, decision F9's addendum of 2026-10-05): one decision
  whose Personalspace this Environment holds (`personalspaceHolder`), by the GitHub
  account its gh is signed in with and, on a personal Remote Environment, only for the
  handover's Owner. Anything else is listed blocked with its reason and no modules, and
  none of it is read or started. The Launchpad remembers the decision for a minute; the
  page's catalog shows the last one and never waits for GitHub.
- **Exists on GitHub:** cloned only. **Missing:** created from
  `Lazurio/PersonalspaceTemplate_GEN3` as a **private** repository of the account
  (`POST /repos/{template}/generate`, `private: true`), refused when GitHub reports it
  not private (`personalspace-not-private`), awaited until its `main` exists, then
  cloned and set up by the template's own bootstrap
  ([F9 addendum of 2026-10-14](decisions.md#addendum-of-2026-10-14-the-install-runs-the-templates-own-bootstrap), #377).
- **The template's bootstrap** (only for the Personalspace this run created). Before
  anything is created, `create` asks for what the setup needs: Bun (`~/.local/bin/bun`,
  else on the PATH; `personalspace-toolchain-missing`) and an identity to commit with:
  the user's own Git identity (`user.name`, `user.email`) where it is set, else
  their GitHub identity (the profile's name, else the login, and `<id>+<login>@users.noreply.github.com`) given per commit with `git -c`, never written by this install, for an Environment whose gh was not signed in through Lazurio (the curated gh sign-in sets the same identity globally where it is missing: [F19 addendum of 2026-10-14](decisions.md#f19--curated-installation-and-login-of-catalog-tools)) (`git-identity-missing`
  only when neither is known). After the clone, `bootstrap`
  checks that the checkout is clean and carries the template's marker
  `personalspace.template.json` (`personalspace-template-unexpected`), then runs
  `bun run --cwd <checkout> bootstrap -- --login <login> --display-name <name> --apply`
  with the user's gh and git: the template names the owner in `personal.gen3.json`
  and `modules.manifest.json` and creates and clones the private
  `<login>/<login>-gbrain` (root decision 0046). The name is the GitHub profile's,
  else the login. `--install-gbrain` is not passed: installing the gbrain CLI stays the
  user's choice, and the template's own rule accepts a doctor that is `incomplete`
  only for that deferred `gbrain.cli`. The Platform writes neither file; it reads what
  the template wrote and requires it to name the signed-in account with a gbrain
  repository. A failed bootstrap is `personalspace-bootstrap-failed` with the
  template's own reason: the repository stays created and cloned, nothing is
  committed, pushed or removed, and the detail names the next step (fix the cause, run
  the same command in the checkout, then commit and push as the template's manual
  says).
- **push** commits exactly the files the template's manual names, with its messages:
  `personal.gen3.json` and `modules.manifest.json` to `main` of the new Personalspace,
  and `gbrain/.gitignore` to `main` of the new gbrain repository
  (`personalspace-commit-failed`, `personalspace-push-failed`, `gbrain-commit-failed`,
  `gbrain-push-failed`). Both repositories were created by the same run a moment
  before, so this completes their creation and overwrites nobody's work.
- **An existing Personalspace is never bootstrapped**, present or cloned now: its
  `main` is the user's Publication, and the bootstrap would run code of a
  repository this run did not create. `bootstrap` is `skipped`: when its
  declarations name an owner, with that owner; when they still hold the template's
  placeholders (`owner-github-username`), the item succeeds with the warning
  `personalspace-placeholders` (`warnings` of the item) and the step's detail names
  the next step: in a task worktree (`personalspace/.worktrees/<task>`) run the
  template's bootstrap, commit the two files and open a pull request into the
  Personalspace. The template's bootstrap supports a task worktree: it writes only
  into the worktree and keeps `gbrain/` in the primary checkout.
- **Under a Lazurio Folder.** The template recognises the Platform's Folder
  (`.lazurio/preferences.json`) above `personalspace/`, as it recognises the Lazurio
  root by `launchpad.gen3.json`; a Folder outside any Git repository has no root
  repository the mount could leak into, so the root's Git checks do not apply there
  (Lazurio/PersonalspaceTemplate_GEN3, "Co bootstrap kontroluje nad
  `personalspace/`").

### One operation at a time, and its leftovers

A kernel `flock` per Folder in the install base (`<base>/content/content-<digest>.lock`,
beside the product's `update/lock`; the Folder's `.lazurio/` admits no foreign entry)
serializes the CLI and the Launchpad (`content-busy`). It is coordination only: an
interrupted run leaves only its temporary sibling, whose exact name and marker file
(`.lazurio-content`) identify it; the next run that materializes the same destination
removes it under the lock. A lookalike without the marker is left untouched, and no
read (status, catalog) removes anything.

### Surfaces

- `lazurio organization install <github-login> [--role module-contributor|module-maintainer|module-reader] [--root <owner>/<repository> [--organization-id <id> --repository-id <id>]] [--folder <Folder>] [--json]`
  (`--root` is the explicit source of [the root](#where-the-root-repository-is), verified
  the same way; `builder`, `steward` and `reader` are deprecated aliases of `--role`
  with a notice on stderr)
  and `lazurio personalspace install [--folder <Folder>] [--json]`: one line per step
  event (`{"kind":"content-step","item":…,"key":…,"state":…,"detail"?,"code"?}` with
  `--json`), then the result (`{"kind":"content-install","state":…,"items":[…],"failure"?}`).
  Exit 0 installed, 1 failed, 2 usage or not allowed here.
- `GET /api/content`: `{ allowed, reason?, items }`; an Organization item is
  `{ kind, login, name?, state, reason? }`, the Personalspace
  `{ kind, login, state, onGitHub?, reason? }`, `state` one of `absent`, `present`,
  `blocked`. One gh read for the account, one more for the Personalspace; the
  Launchpad reuses the decision about a present one for a minute (#186).
- `POST /api/content/install` with `{}` (everything the Environment holds: on a
  workstation the Organizations already in the Folder and the Personalspace) or
  `{ "items": [ { "kind": "organization", "login": "…" } | { "kind": "personalspace" } ] }`:
  `202 { "job" }`, `409 { "error": "busy", "job"? }` (without `job` when another
  process holds the lock), `403 { "error": "not-allowed", "reason" }`, `400` for a
  malformed body. Same admission as every write (`/api/tools/update`). Where the
  Environment signs in as its user, also `403` with `"reason": "ai-missing"` while its
  AI is provably missing (root decision 0201 point 3, [F36's addendum of
  2026-10-15](decisions.md#f36-addendum-of-2026-10-15-začínáme-the-basics-from-live-facts-ai-first-root-decision-0201)):
  the content never starts before an agent could help with it.
- `GET /api/content/root-access?org=<login>`: `{ kind: "root-access", write }`, whether
  this Environment's GitHub identity can prepare that Organization's root (an active
  Organization Owner, or `write` on `<login>/<login>_GEN3`). Only for the Organization whose newest installation
  stopped at `root-not-found` or `organization-unreadable`; for any other the same
  `write: false` without asking GitHub.
- `GET /api/content/jobs/<id>`: `{ id, state: running|succeeded|failed, steps, failure? }`;
  `steps` holds the latest state of each step, `item` is the request item
  (`{ kind: "organization", login }` or `{ kind: "personalspace" }`), a failed step has a
  stable `code` and an English `detail` for agents. Jobs are in the Launchpad's memory;
  the last 16 stay readable.
- `GET /api/content/jobs/latest`: the newest of them in the same shape, `404` before the
  first. The Launchpad page reads it on load, so a reload, another tab or another device
  shows the same run or stop as the page that started it, and the line in Apps agrees
  with the shell document's `setup`, which reads the same newest job.

Failure codes are `contentFailureCodes` in `src/content/model.ts`; the Organization
`check` fails with the catalog's own reason (`organization-conflict`, …).

### Where the root repository is

**Decided by Matěj on 2026-10-05 (root decision 0188): a name is never trusted, it is
only a candidate, accepted after the repository declares itself the root.** A
repository declares itself the root of login `L` when its own
`lazurio.organization.json` on its default branch, read through the Environment's gh
before anything is cloned, is an Organization (not a template) whose
`organization.forge_binding.locator` is `L` and whose `root_repository.locator` names
exactly that repository. The install verifies the cloned commit once more before
publishing it (`root-declaration-mismatch`).

**Installation and recovery with a known binding (0251).** When the handover names
`owner.root_repository`, Apps and the CLI use the recorded locator and both IDs
even with no existing checkout. A conflicting CLI request stops with
`root-binding-conflict`. A matching name alone retains both IDs.
For a manual recovery without this handover field, supply the exact root
and both decimal GitHub IDs from the approved migration record, including when
restoring an empty Folder. For example, with synthetic IDs, run
`lazurio organization install Alpha --root Alpha/alpha_GEN4 --organization-id 1 --repository-id 42`.
Keep the expected IDs independently of the checkout being recovered. A name alone
cannot detect replacement by a repository with a new, internally consistent manifest.

The account-based installer compares verified declarations with GitHub's live owner
and repository IDs. It also checks the handover's Organization ID when present.
With both CLI IDs supplied, an unverified declaration is refused. The clone must
retain the verified binding and GitHub must still confirm it before the directory
is moved into place. A held checkout must have the requested origin, and the installer
checks the inventory's verified IDs before installing any children. On failure it
leaves existing work in place. A named request never tries a different repository.
A public Environment cannot verify a pinned request and refuses it without a clone.

Only the manual flags expire with the request. The handover binding remains
in the Folder. For a held root, Apps content status and synchronization check the
local declaration, origin and live identity. During an Organization rename,
the handover and the declaration can change in either order. The repository
name must stay the same. GitHub must resolve the handover, declaration,
origin and current name to one readable repository with both recorded IDs.
Synchronization verifies both ends again before rewriting an old origin.
A reused login or missing proof stops the operation. Synchronization also checks the
fetched commit's declaration before fast-forwarding. When the live check is
unavailable, including a Team Environment with only a git helper, synchronization
stops before fetching. Such an Environment still needs a qualified way to verify
identity before conversion.

Unconverted bindings and retained readers keep discovery, including reads of
an archive. A failed conversion never selects that archive. To return to a
previous binding, stop the move and explicitly restore the matching pre-move
handover and Folder checkpoint through the approved recovery procedure.
A refresh cannot discard the recorded ID. No suffix marks a binding as moved.

**The target source is the Dashboard's Organization record, fed by the Organization's
Lazurio for GitHub app installation.** It does not exist yet; finding the candidate by
name and by scan is the interim way until it does. The verification stays with every
source, the Dashboard included: a named root is accepted only after it declares itself
the root.

`resolveOrganizationRootRepository` (`src/content/organization-root.ts`) takes an
Organization the Folder already holds as its own root, and otherwise asks one typed
list of sources in order:

| Source | Kind | When it finds nothing | When its repository does not declare itself |
| --- | --- | --- | --- |
| `explicit`: the CLI's `--root <owner>/<repository>` | Named | Next source | `root-declaration-mismatch`, no other source |
| `dashboard`: the Dashboard's Organization record (**target; not wired yet**) | Named | Next source | `root-declaration-mismatch`, no other source |
| `name-candidate`: `<login>/<login>_GEN4`, then `<login>/<login>_GEN3` (LZD-0041 G1; interim) | Discovery | Next candidate, then next source | Next candidate, then next source |
| `scan`: the Organization's repositories this account can read, not archived (interim) | Discovery | `root-not-found` | Exactly one that declares itself is accepted; several are `root-ambiguous` |

A named source that names a repository of another owner is `root-owner-mismatch`
before GitHub is asked; a source GitHub does not answer is `github-unavailable`, never
"absent". The scan reads at most 1 000 repositories, eight at a time. The role rules
above are unchanged and run after the root is known.

## What this does not mean

- It is not a port of the legacy updater's source-root update; the product is not a
  repository on the Machine.
- It does not make Platform an Organization reconciler that adds, removes, switches or
  repairs content in the background.
- It does not grant, cache or infer provider access.
- It is not a background reconciler of its own: synchronization of existing
  repositories (fetch, strict fast-forward of clean primary checkouts) runs at the
  Launchpad's existing sweep and as an explicit command; installation of absent content
  runs only when a user or an authorized Task Agent invokes it for their own Environment.
