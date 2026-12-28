# Lazurio Platform architecture

> **Approved target update, 2026-10-06 (root 0192, since 2026-11-14 decisions 0245, 0246 and 0247):** [Account and Environment access](docs/environment-access.md) refines organizational admission: Lazurio membership and full/app grants, optional GitHub for visitors, Organization Admin approval of the exact Headscale device, and delegated same-Organization sharing. Conflicting older target statements below are superseded; implemented behavior and evidence remain baseline only until a qualified migration. No runtime changes in this documentation update.

Status: implementation contract aligned with decision 0144, updated 2026-09-19. Product direction is supplied
by Matěj; this document does not claim that the target is deployed. Decision
amendments and rollout gates are in [decisions](docs/decisions.md).

The 2026-09-19 reconciliation (decisions F2 rewritten, F8–F12 added) records accepted
direction for private and team hosted workspaces, OS-owned applications, content
synchronization, workspace presets and hosted entry. None of it is implemented; each
section below says so where it applies.

## Outcome and invariants

Provide a stable, maintainable product for hundreds of users building their own
Organizations, on local or hosted environments, including Buddy.
Removing architectural debt is the purpose; converting JavaScript syntax alone is
insufficient. **Lazurio Platform** is the chosen public source-available product and
codebase. Its reviewed source produces Lazurio releases; a source checkout is never the
installed product and does not remotely apply Machine changes. Architecture,
implementation and verification are transparent;
private data and credentials remain in their existing custody boundaries.

1. A normal installation and upgrade operate without any Platform source checkout.
   Installed Lazurio contains CLI, Launchpad and Lazurio Folder Factory. CLI and Launchpad
   invoke the same core; the shared core applies configuration and desired changes locally.
2. Lazurio Folder Factory plans, generates and reconciles only enumerated Lazurio-owned
   instructions/configuration in a non-Git Lazurio Folder.
   Organization repos, Personalspace, Git state and runtime data are never generator inputs to overwrite.
3. Every operation identifies the actual user, Machine Owner and higher host or hosting operator boundary.
   Owner-local work uses the existing Machine/filesystem boundary; GitHub remains
   access authority for connected provider operations. Text, local paths and profile
   labels cannot grant provider access (proposed binding distinction in decision F6).
   On a team workspace provider operations are attributed to the Team through the
   brokered identity; a connected user is never presented as a named individual
   without an actual identity proof.
4. CLI and UI invoke the same use cases, validation and errors. Each persistent fact has one owner.
   For business collaboration, first map the team's work to existing GitHub
   mechanisms. A price list can use an issue for the reason, a pull request
   for the proposed change, CODEOWNERS for routing and a branch rule for
   required review. The Organization controls its own teams and permissions.
   Lazurio can present this workflow in the team's language. Read access and
   approval state from GitHub, submit changes through the authorized identity
   and confirm the result there. Never maintain a parallel grant or approval
   list. A GitHub role has the same meaning for a person and an agent.
   An audit record explains a past action and grants no current rights.
   Separate mandates for acting on behalf of others, independent review,
   Organization Admin appointment and application access still apply.
5. A failed operation preserves the last known usable generation or stops with recoverable evidence.
   Unknown state is a refusal to mutate, not permission to rebuild.
6. The legacy source-working directory is an explicitly transitional path with a
   retirement gate. A hosted workspace is either private (one user) or a team
   workspace (Organization-owned, brokered identity); both are first-class. What
   retires is ad-hoc sharing of a personal environment, not the team workspace.
7. "Update Lazurio" (product bytes) and "Synchronize content" (Organization
   repositories) are separate operations with separate commands, locks and outcomes.
   Neither performs or implies the other.

The legacy Folder conversion is one-way and in place: retain Organization/Personalspace
paths and functional repositories/worktrees, apply a profile from the installed release,
and retire only identified old product content after preserving unique work. Legacy Git
is inventory/provenance, not profile-branch delivery. Recovery proceeds forward; a runnable
legacy-installation rollback is not required. See the migration contract for boundaries.

Product updates have a separate failure contract: prepare beside the active version;
failed preparation preserves the existing usable product and working data; an
interrupted activation is reconciled by the next command from what is on disk. A
release is accepted only with a verified attestation of the exact-tag release
workflow and never below the durable version floor; nothing bypasses that check.
See [product update](docs/update.md) and decision F13. One-way Folder migration does not weaken this
product-update preservation requirement.

This preparation does not rewrite legacy apps, migrate current hosts, implement
account/billing services, choose commercial terms or create a release mandate.

## Current state versus target

### Machines handover boundary

Machines owns provisioning, network, firewall, SSH and the infrastructure gateway;
Platform owns the environment inside the Machine. Platform consumes the upstream
`lazurio.machine.json` read-only, with an exact schema/provenance pin, not another
identity schema. Identity and Owner/Team names do not grant access. See the
[handover consumer](docs/machine-handover.md) for the limited Linux/remote/human
entrypoint and protected empty-layout initialization.

This boundary is accepted in decision 0144 of the [decision register](docs/decision-register.md).
Machines delivers the Machine online with its handover identity and selected installed
Platform release. The local `lazurio` CLI and the user own Environment setup and
updates afterwards; Machines is not a second Organization/module reconciler.
The current increment is **foundation + Folder handover pilot, not Environment
installation**.
Organization materialization, tools/sign-ins, the first real GitHub Release through the
product update path and gateway
integration remain separate qualification gates. Organization conversion remains an
experimental preview until consumer/rollout qualification. The existing Core schema
is already authoritative; see [contract convergence](docs/organization-contract.md)
and [module adoption](docs/module-adoption.md).
The [tool and sign-in proposal](docs/environment-tools.md) separates explicit local
preparation from user-owned provider authentication; it does not claim either is implemented.

The nearest controlled pilot is one private canary VM, delivered by Machines, through
a real GitHub Release, with one agreed preset/Organization/module, a real agent
task and a repeated infrastructure apply that preserves identity, content and the
selected version; the team preset follows. The ordered work is the
[nearest-pilot sequence](docs/acceptance.md#nearest-pilot-sequence). Personal migration,
the full OS/purpose/language matrix, Dashboard identity, analytics, marketplace and
public release remain later gates, not prerequisites of this limited pilot. This does
not waive public signing requirements or authorize infrastructure operations.

Canonical-only Organizations are the normal case. Since Matěj's decision of
2026-09-28 (F22 point 1) both a parity-valid `transition` root and a canonical-only
`current` root execute; the earlier transition-only gate and its
[exit criterion](docs/organization-contract.md#exit-from-transition-only-admission)
are a historical record.

### Product transition

| Concern | Existing evidence | Platform target |
| --- | --- | --- |
| Lazurio Folder | Supported source checkout also acts as the working directory | Installed product outside a thin generated non-Git Lazurio Folder |
| Distribution | Legacy npm gate explicitly expects package-only Launchpad unavailable | Full CLI and Launchpad work from installed artifacts, with source absent |
| Runtime | Existing CLI/core boundaries and extensive preservation fixtures are useful evidence | Port proven invariants into small owner-focused TypeScript modules |
| Hosted work | Shared Hosted Team Workspace is current documented model | Two first-class kinds: a private workspace for one user and an Organization-owned team workspace with a brokered identity; higher provider boundary stated for both |
| Profile | Existing resident build profiles and locale contracts; no complete profile switch capability | Versioned preferences regenerate only owned output through one core use case |
| Dependency repair | Current decision 0133 rebuilds derived dependencies from the lockfile | Preserve that distinction: dependencies are rebuildable; user work is not |

Current-source observation is pinned to `HumanAndMachines/Lazurio` commit
`66dca7f09ec6e26e0c200db53903ab52a3d2b3dd`. The package gate in
`distribution/npm-package-gate.mjs` expects `LAZURIO_LAUNCHPAD_RUNTIME_UNAVAILABLE`.
This is evidence of a missing full-product packaging path, not evidence that every
existing runtime is broken. Module length alone is not a refactoring criterion.
Compatibility adapters must have retirement gates.

## Ownership and dependencies

```text
CLI entrypoint ───────────────┐
Launchpad HTTP/API adapter ──┼── application use cases ── platform/provider adapters
                             │          │
browser UI ── typed API ─────┘          └── pure contracts/profile renderer

Platform source → versioned build → installed Lazurio ─┬─ CLI
                                                       ├─ Launchpad → shared core
                                                       └─ Folder Factory → Lazurio Folder
                                                                            └─ selected profile (input)
Organization/Personalspace repos ← their own Git/data owners; never build output
```

### Seven ownership boundaries

This is the map of the product. Everything Platform does falls inside exactly one
boundary; the fact table further below refines each boundary into individual facts.
All seven live in one Platform package; a boundary is not a package, process or daemon.

| # | Boundary | Owner | Platform's role | Platform never |
| --- | --- | --- | --- | --- |
| 1 | Installed product | Distribution: authenticated artifacts, trust, activation and Recovery mode (no program rollback) | Is the owner | Touches repositories, preferences, tools or data during update |
| 2 | Environment configuration | The local core: accepted settings, preset reference, overrides and their revisions | Is the owner | Accepts a second writer or silent remote precedence |
| 3 | Generated Folder content | Folder Factory: enumerated outputs and their provenance | Is the owner | Writes outside the enumerated owned paths |
| 4 | Organization content | Organizations: manifests, repositories, application declarations. GitHub is the access authority | Coordinates explicit materialization and synchronization | Creates a second allowlist, schema or ACL; treats occupied paths as disposable |
| 5 | Application execution | Modules own commands and preparation; the OS service manager owns persistent processes | Coordinates operations through one shared core | Runs its own supervisor; adopts or signals foreign processes |
| 6 | Machine infrastructure | The hosting engine: provisioning, custody, network, gateway, descriptive handover | Reads the handover read-only | Provisions, changes access or rewrites Machine identity |
| 7 | Optional services | Account authenticates the service user; Dashboard captures requests and shows observations; the private composition pins compatible components | Accepts typed, revisioned requests through the ordinary use case | Requires any of them for a self-hosted Environment; lets them grant repository access |

"One core" means one implementation and one coordinated writer per resource, not one
permanently running process required for every command. Folder and update operations
execute directly from the CLI; application operations address the same OS-owned
services through the same core. Boundary 5's service-manager ownership is implemented
for Linux (systemd user services; status and stop also work from the CLI without a
Launchpad, start and preparation do not);
boundary 4's synchronization of existing repositories is implemented (the
Launchpad's sweep and `lazurio organization sync`, decision F9's amendment of
2026-10-24) and boundary 7's typed requests are accepted direction, not implemented; see [module adoption](docs/module-adoption.md#application-lifetime--implemented-for-linux-session-scoped-on-macos),
[content synchronization](docs/content-sync.md) and
[workspace presets](docs/workspace-presets.md).

TypeScript with pinned Bun development/build tooling is confirmed. The specific UI
framework remains open. The target terminal bootstrap delivers a standalone executable
without a separately installed user Bun/Node/npm prerequisite.
Start with one repository and one package, divided into directories when a real
consumer needs the boundary. Do not create a package, daemon or generic interface
per box. Core must not import CLI, browser, server or ambient filesystem state.
The application layer sequences operations. Adapters perform bounded filesystem,
process and Git/provider work. The server is a long-lived invocation of the same
installed executable, not a separate implementation of installation/profile logic.

| # | Fact / capability | Canonical owner | Consumer and lifecycle |
| --- | --- | --- | --- |
| 1 | Source, profile templates, skills, default rules | Reviewed Lazurio Platform source | Build produces immutable release artifacts; no runtime edits to source |
| 1 | Installed executable and assets | Product installer/updater | Versioned OS-standard user installation location, manifest and the active version |
| 2 | Chosen collaboration profile, locale, detail preference | Machine-local versioned settings selected on that Machine | Profile use case validates then generates instructions; upgrade preserves preference |
| 2 | Workspace preset reference and explicit local overrides | The same Machine-local settings owner | Immutable reference plus revisioned overrides; never grants, rosters, tokens, mandates or analytics consent (accepted direction) |
| 3 | Lazurio Folder generation and expected digests | Lazurio Folder Factory and its installed generation manifest | CLI or Launchpad invokes the shared core locally and replaces only listed owned paths |
| 4 | Organization identity, repo and app declarations | Organization manifests | Discovery and lifecycle consume them; Platform source never creates a second allowlist |
| 4 | Organization repository checkouts | Their Organization and Git; Platform coordinates explicit installation and synchronization | Absent destinations materialized atomically by the explicit installation; clean existing ones fast-forwarded by the Launchpad's sweep or `lazurio organization sync`; dirty, wrong-branch or diverged state blocks (implemented 2026-10-24) |
| 4 | Git access, membership, publication permission | GitHub | Live checks for online mutations through the workspace's provider identity; offline state is not fresh authority |
| 4 | Planning and delivery status | Owning Organization Mission Control | Links to code and knowledge; no product-local task ledger |
| 5 | Module-specific preparation, dependencies and database setup | Owning module under its Organization's standard | Explicit module preparation through the shared core; read-only status never provisions or repairs |
| 5 | Running app processes | Linux with a reachable user service manager: systemd, as transient user services (implemented). macOS and everywhere else: the session-scoped guarded process group of the Launchpad. One `ApplicationRunner` seam, selected explicitly | One owner per application, identity and state queried from that owner (`InvocationID`, control group), never from saved PIDs; a Launchpad exit never stops a service-owned application and a Launchpad crash never blocks operating it (coordination by a kernel lock that dies with its holder; the retained transactional lock covers dependency preparation only); bounded preparation subprocesses stay with the guarded-process owner; reboot persistence is a separate explicit setting, not built |
| 6 | Machine identity, gateway and admission | The hosting engine | Read-only handover; Launchpad revalidates the browser session at the gateway's configured auth endpoint (accepted direction) |
| 7 | Service-user identity and managed requests | Lazurio Account and Dashboard, optional | Typed requests with an expected local revision; conflict on concurrent local change |
| — | Secrets and provider recovery | Existing credential/provider custody | Reference/operation proof only; no secret material in manifests or logs |

Installed executable location uses OS-standard per-user data/install conventions;
the target Lazurio Folder remains `<home>/Lazurio`. The release activation mechanism
must work on native Windows without assuming executable overwrite or POSIX symlinks.
Detailed physical layout is an installer-slice decision, constrained by these owners.

Platform developers use a separate source checkout. The canonical repository was renamed
to `Lazurio/LazurioPlatform` on 2026-09-13 while preserving its GitHub repository identity
and history. An Organization may temporarily retain the legacy local mount
`productionspace/LazurioFactory` until its guarded path migration to
`productionspace/LazurioPlatform`. Existing `development/Lazurio` legacy-source
coordinates remain migration provenance; changing a directory name does not select
a runtime. Legacy `development/Lazurio` is not part of the target standard Lazurio
Environment.
Retire an existing checkout only through the dependency/ref/worktree/dirty-work
inventory and restore gates in the migration contract; nothing is removed now.
Isolated worktree testing and explicit integrated-candidate Machine activation are
different accepted workflows, defined in [release lifecycle](docs/release-cycle.md).
Program selection and Lazurio Folder selection are independent; source edits
are never live.

Local operation exclusion has one owner-bound persistent lock inode. The
development APFS/ext4 adapter holds native kernel exclusion through the pinned
runtime, so process death releases exclusion without deleting evidence or guessing
from a PID. CLI, Launchpad and installation retain their existing owner boundaries.
Dependency operations retain the earlier blocking protocol until surviving-writer
cleanup is proven; both protocols refuse each other's occupied lock path.
No owner gets a competing recovery lock. Acquiring
exclusion never clears a pending transaction. Unknown/legacy lock protocols remain
refused; see the [lock and recovery contract](docs/migration-and-recovery.md).

### The user's files

The Launchpad's Files page ([decision F35](docs/decisions.md#f35--files-the-operators-documents-through-the-launchpad))
serves exactly the Documents folder of the account the Launchpad runs as,
`<home>/Documents`, behind the admission every route already has: the gateway session on
a Remote Environment, the session token locally. The folder is the user's own data,
owned neither by the Folder nor by an Organization; the product writes there only what the
user uploads, never replacing a file. One set of path rules in the shared core and one
Documents adapter serve the routes and `lazurio files link`, which prints the link agents
hand over. Nothing about it grants access or creates a public link.

## Workspace module contract and first usable milestone

**Confirmed direction:** Platform standardizes how module operations are invoked,
coordinated and reported. A module owns the concrete preparation of its internal
dependencies. CLI and Launchpad invoke the same core and lifecycle owner, not two
implementations of installation or process management.

“The module works” means completing the entire user journey:

1. Install or prepare its declared dependencies.
2. Start the selected application.
3. Open it and verify a representative basic function.
4. Inspect its actual state.
5. Stop the application and its owned processes.

Equivalent selections and conditions must produce equivalent outcomes through CLI
and Launchpad, including understandable failures. Installer exit zero, a live process
or HTTP 200 alone does not establish that this journey works. Opening the application
must target the selected running instance; on a remote Machine, the access route must
be qualified rather than assuming that the user's browser runs on the server.

### Module-owned dependencies, Platform-owned coordination

A module with a separate database declares how that dependency is checked and prepared
through the standard module contract. Platform does not implement a special database
resolver for each application. The explicit preparation operation may obtain or initialize
the required database through the module's supported procedure and actual applicable
rights. The exact procedure, source and data prerequisites must be established in the
owning module, not guessed by Platform.

Read-only status/Doctor inspection never silently installs, clones or repairs anything.
A missing database can mean “preparation required”; an explicit preparation operation
then either succeeds with verified postconditions or returns an actionable failure.
Missing dependencies or failed preparation must never become a false installed/ready
state. Existing databases must not be replaced with empty or test data to make a check
pass. Module scripts remain authorized code execution, not a sandbox or a self-certified
proof of success; observable readiness and functional qualification are still required.

Application lifetime — implemented for Linux: long-running module applications are
owned by the OS service manager (transient systemd user services generated from
validated declarations), so Start survives a Launchpad restart — demonstrated for a
graceful and a killed Launchpad. Survival across a product activation is the purpose
and is not yet exercised. Bounded preparation
subprocesses keep the guarded-process ownership; macOS keeps session-scoped
applications; no Lazurio supervisor is built. Reboot persistence, lingering and
launchd are not built. This changes the session semantics of upstream decision 0137
and the upstream amendment is still open; see
[module adoption](docs/module-adoption.md#application-lifetime--implemented-for-linux-session-scoped-on-macos).

The shared core owns scope checks, sequencing, cancellation, coordination of process
ownership and consistent results. Conflicting preparation/install/start/update operations share the
resolved dependency owner's coordination boundary. Frozen package installation and
bounded cleanup remain reusable Platform effects, not application-specific DB logic.
An explicit clean install may remove only the verified derived dependency tree; it must
not remove source, lockfiles, Git state, databases, other checkouts or a global cache.

### Adapt modules to the target standard, then expand

Workspace modules follow an Organization-selected supported standard. TypeScript with
Bun is the first reference path, not a universal prohibition on other stacks. Adapt the
selected existing modules and deprecated dependencies in their owning repositories,
preserving functionality, data and user changes. Do not reproduce each historical
exception as a permanent new-runtime compatibility mechanism.

Qualify one representative application first, then a second application with a separate
Repository DB so that a simple web app does not hide dependency complexity. For each,
run the complete journey through both interfaces on an isolated local Mac copy, then
on clean local macOS and Linux VMs, without waiting for CI. Use nonproduction test data
and no live customer checkouts or personal credentials. The DB case covers both successful
explicit preparation from the missing-DB state and failed preparation without false
readiness. Reset test environments to a known clean state for repeatable runs.

Add further modules only after both candidates pass these host and VM journeys. Record
other differences without automatically expanding implementation scope; address current
milestone blockers first. Record exact source/artifact revisions, scenario outcomes and
evidence rather than declaring support from a plan or compilation. These are acceptance
requirements, not a claim of completed tests. Windows, other supported architectures,
signed distribution and release qualification remain subsequent required gates.

### Deliberately open implementation details

The exact module operation interface, each module's database acquisition/setup procedure,
and the representative functional check for each candidate still need to be specified
and verified in their owning scope. These open details do not change the boundaries
above: module-owned preparation, one shared CLI/Launchpad lifecycle, adaptation to the
target standard, and qualification of both candidates before expanding module coverage.
Do not infer automatic database provisioning or legacy compatibility requirements from
a missing implementation detail.

The bounded development declaration and its current implementation limits are tracked
in [module adoption](docs/module-adoption.md#development-preparation-declaration).
Reading a preparation declaration does not authorize execution or establish readiness;
it must not be reported as completion of the module journey above.

## Confirmed system topology

A **Lazurio Environment** is one Machine's operational composition of compatible
installed Lazurio components and its correctly materialized **Lazurio Folder**.
`Managed Root` and `Lazurio Root` are historical aliases, not current user-facing names, because `root`
is ambiguous on Linux. Machines share a versioned environment contract and conventions/interfaces.
They do not share one live directory and are not required to hold identical state.

The **Conglomerate** is the end-state fleet/graph of Machines and their Lazurio
Environments across Organizations, including meaningful relationships and flows of
data, information and work. It is not a directory, an Organization, an access boundary,
an ACL or an authority. Canonical decision 0144 accepts this graph meaning while
preserving decision 0128's deprecation of the old root/product name. A `Conglomerate
Host` is the distinct infrastructure Machine hosting the Conglomerate's services
such as Headscale and Vaultwarden, not the graph itself or a shared permission grant.

Dashboard initially presents the whole-system overview and reasoning surface. It owns
neither access nor a parallel copy of truth. GitHub remains the source and publication
authority for each connected Organization (Environment entry: decisions 0245, 0246 and 0247), and
Machine facts remain local. Personalspace, credentials and
private content are not centralized or crossed. If Dashboard later originates a desired
change, that intent must write through to the fact's natural owner and the target Machine
must apply it through the local shared core exposed by CLI and Launchpad. The accepted
shape is a typed, resource-specific request carrying an expected local revision; the
core answers with the accepted or rejected revision and the observed outcome, and a
concurrent local change is a conflict. There is no generic desired-state-to-Machine
pipeline ([workspace presets](docs/workspace-presets.md#typed-requests-with-an-expected-revision)).

This is intentionally a minimal projection/view, not a central control plane. Whether
any central registry exists is open because it may conflict with the current
no-central-registry/no-global-sync rule. Also open are topology ownership,
discovery/projection/freshness, future write-through, privacy/observability, the physical
legacy local-mount migration and the legacy terminology migration. No implementation mechanism for
those choices is selected here.

## Public platform and private managed services

The public Lazurio Platform must remain independently installable and self-hostable for
personal and internal Organization use. It does not require Lazurio Account, Dashboard
or Human and Machine hosting to form a working Lazurio Environment. On a hosted
workspace the gateway authenticates admission and Account login only names the service
user; a self-hoster may supply their own qualified gateway configuration
([hosted entry](docs/hosted-entry.md)). GitHub is the authority for source permissions
and publication (repository grants, Team capabilities, branch rules). Target entry into
Environments follows decisions 0245, 0246 and 0247 ([Environment access](docs/environment-access.md)):
people enter only through a tailnet, with a Lazurio account, active membership, a
device approved by the Organization Admin and a grant to the Environment or to an
app. In GEN4 the Organization's Deployment Repo holds the boundaries of trust and
Lazurio Auth holds their use, and every entry, by SSH or in the browser, is a
short-lived credential that Auth issues and records. The one exception is the
break-glass entry of the host's holder: its credential is kept in the host's
custody and does not come from Auth, so it works when Auth or its key vault is
unavailable.
Until that is deployed, entries keep their present ways and the existing GitHub Team
gates are the marked migration implementation; no second access list is created.
An external implementer may help a customer deploy Lazurio for that customer's own
internal use; that implementation work alone is not a competing managed Lazurio service.

`HumanAndMachineEmpire` is the private integration repository owned by Human
and Machine s.r.o. It may pin the public Lazurio Platform together with private Lazurio
Account/Auth, Lazurio Dashboard and managed-hosting components for authorized company
collaborators. It is a development, test and service-delivery composition, not a runtime
authority or second source of Platform code. Component changes remain in their owning
repositories.

The public Platform is source-available under Elastic License 2.0. Personal and internal
company self-hosting remain allowed under that license. A third party offering customers
a hosted or managed service exposing a substantial set of Lazurio functionality requires
a separate commercial agreement from Human and Machine s.r.o.; approved partners may
receive such terms. Exact partner contracts, pricing and service implementation remain
open and outside this public architecture.

## Environment composition

Confirmed launch minimum: compose Windows local human use, macOS local human use,
remote human use on a virtual Machine, and Buddy on a virtual Machine from one shared
Folder foundation, not four separately maintained templates. Compose the execution
Machine's detected OS (Windows/Linux/macOS), local versus remote use, purpose and
language. A Windows client accessing Linux configures the Linux execution environment.
Remote use is an access context, not a permission grant or a relocation operation.

Each of the four launch journeys must support Czech and English for generated agent
instructions and Lazurio UI. Language changes do not rename Folder paths or translate
Organization/Personalspace content. All variants preserve the same logical Folder layout
and existing working paths during migration; absolute home paths may differ by OS.
The virtual-Machine OS/support combinations remain to be qualified, not inferred here.
This minimum does not waive the existing native three-OS/two-harness acceptance gates
or promise every possible combination. It does not grant access to private Personalspace.

| Axis | Meaning | Does not mean |
| --- | --- | --- |
| Platform | Detected OS, architecture, supported ABI and capabilities | Linux is Buddy; Windows is nontechnical |
| Purpose | Human work, Buddy acting for a user, or automated work in an Environment (decision 0156) | Organization role or permission |
| Expertise | Domain methods and task competence, e.g. senior marketing specialist | Proven quality from a senior label |
| Collaboration / proactivity | Responsive drafts or proactive coordination within mandate | A persistent runtime, automatic access, merge or release authority |
| Explanation detail | Concise outcome versus implementation detail | Different approval authority |
| Locale | Versioned Lazurio Folder-owned instruction language and UI language | Translation or modification of Organization-owned content |

Validate supported combinations from the release manifest. Unknown combinations
fail before mutation. Keep legacy machine enums as migration input, not guessed
aliases. Roles such as Organization Admin, Module Maintainer or Module Contributor
([decision 0234](docs/decision-register.md#0234--the-names-of-access-roles-one-vocabulary-for-every-text-screen-and-agent))
remain per Organization. The Module roles are verified live at the provider. An
Organization Admin requires a verified appointment (decision 0245).
GitHub ownership alone grants neither that appointment nor Environment access.
If the appointment cannot be verified, stop before administrative work.
Keep these roles separate from Machine kinds and product distributions.

A hosted human environment is one of two first-class kinds (decision F2, upstream
decisions 0147–0149). A **private hosted workspace** is dedicated to one named
user, who signs in with their own provider identity; it may be owned by an
Organization and then does not mount that user's private Personalspace. A **team
hosted workspace** is an Organization-owned Machine with one OS account to which
several users connect: it holds no personal credentials and no Personalspace, its
provider identity is the brokered platform App identity, its changes go through pull
requests, and attribution and revocation run through that brokered identity. A
personal environment is never shared ad hoc. The kinds are selected by the four
hosted [workspace presets](docs/workspace-presets.md): `hosted-personal` (the one
personal VM of a user), `hosted-organization-personal` (an Organization-owned
work VM assigned to one user), `hosted-organization-team` (an
Organization-owned team VM shared by a Team) and `hosted-organization-steward` (the
Automated Environment of the Organization's Henry with one responsible user,
upstream decision 0169; proposed). `hosted-personal` follows
`machine.kind`; between the Organization presets the handover's
`owner.assignment` (Machines v0.12.61, copied from the reviewed owner overlay,
never inferred) is the only selector, and a handover that carries none is chosen
explicitly. The earlier names `hosted-private` and `hosted-team` were never
implemented and have no compatibility path. The presets configure the Environment
and grant nothing. Buddy
belongs to its user's private boundary and is not another user. Automated work has
no seat of its own (decision 0156): it runs in an Automated Environment with one
responsible user, and that custody does not create access to another user's
Personalspace. Organization-owned
work assets remain Organization-owned even when used by one user.

An OS account or container is not sufficient proof of isolation, and the operator
account named in the Machine identity is an OS execution account, not necessarily a
person. The supported
hosting envelope must cover files, process control, credentials, network and
recovery; a parent operator remains a higher compromise domain. No Machine registry
or alternate ACL is added by this proposal.

## Collaboration contract

The default behavior understands the requested outcome, identifies authority and
scope, decides what to do locally and what to delegate, supplies sufficient bounded
context, follows progress, independently verifies returned artifacts and completes
the task or names a concrete blocker. Delegation is not completion.

This is one rule in the generated `AGENTS.md`, not a profile choice: a Chat finishes
its own task, may use subagents and verifies their result, and starts no new Chats
unless the user asks for it there. A person or Buddy starts them and, where one runs,
the Chat Coordinator.

The working profile is defined per Machine, not globally per user. One
user may use a developer profile on one Machine and an everyday
assistant profile on another. OS does not choose behavior. CLI/UI changes affect
only the selected local installation; there is no automatic sync, global override
engine or central Machine registry. Explicit profile import/copy may be considered
later as a separate capability. Personal use does not implicitly install Buddy.
The requested [future marketplace](docs/marketplace.md) distributes pinned
declarative definitions into this same local profile capability. It is outside the
bootstrap; no store, backend, IAM or arbitrary install scripts are introduced.

Predefined and custom profiles are both accepted requirements. A custom profile may
contain free-form working instructions used to compose AGENTS.md and proposed mandates
for expected work. User-authored source remains separate from generated output and
survives regeneration/upgrade; storage format and activation UI remain undecided.

Composition has explicit precedence: harness/system constraints and live provider
rights remain binding; shared invariants and machine-local custom behavior compose,
with custom instructions refining defaults. Conflicts with an invariant are surfaced
for a decision, never silently resolved by last-write-wins. The generated AGENTS.md
identifies its input revisions; custom source is the supported authoring surface.

A proposed mandate is not effective authorization. The actual user in this
installation must supply explicit scope, consent provenance and revocation within
live rights. Import cannot transfer the author's consent, credentials or active
mandate. Mandates can concern a Machine (tools, version activation, owned processes) or
an exact Organization (campaign, publication, merge). Each requires an authorized
user and its own scope; Machine scope cannot grant Organization rights or the
reverse. An action crossing both boundaries must satisfy both, plus live provider
rights and higher constraints. Use the existing mandate owner/model, not profile
metadata as a new IAM. Export
reviews custom content for private data and excludes effective authorization and secrets.

One future marketplace covers both profiles and Organization modules. It shares
catalog presentation, discovery, authorship, descriptions and version metadata, but
keeps separate installation contracts: profile to a specific Machine, module to an
explicit project/Organization under its own rules (owner-local preparation in F6,
live GitHub rights for connected operations). No universal
package or second Organization access authority follows from the shared catalog.

The profile changes instructions and presentation; capability depends on actual
harness tools. With no delegation tools, report the limitation and perform the
bounded task locally when possible. With tools, give each delegate a concrete scope,
expected artifact, owner boundary, acceptance and stop conditions. Do not copy
unrelated Organization or private context. Validate actual diffs, test evidence and
exact versions, not just a delegate's self-report. Cancellation stops owned child work
without destroying artifacts. No profile can authorize publication by implication.

## Versioning and activation

Use separate versions for product release, machine-local preferences schema and generated profile
contract. Each release declares readable/writable preference and manifest versions,
supported platform/purpose combinations and rollback compatibility. A product
version alone cannot prove data downgrade safety.

The profile use case accepts a validated candidate and expected current revision,
renders deterministically, previews the owned diff, stages it and atomically activates
a generation after rechecking the revision. CLI is the supported profile entrypoint;
Launchpad and agents call that same application use case. No second UI writer.
The concrete CLI verbs and JSON schema become supported API only with the first
consumer slice. This repository's experiment is not that API.

New sessions capture the active generation. Running sessions keep their snapshot
and report that a restart is required; do not hot-rewrite instructions in a running
conversation. An upgrade preserves preferences and refuses unsupported schema or
purpose instead of resetting to defaults. A profile switch never installs software
or moves repositories. If generated files were edited manually, show drift and stop;
offer a reviewed preference change, not silent overwrite or bidirectional sync.

Only an independently controlled harness or OS boundary can technically prohibit
self-modification. Hidden directories and read-only policy text are not security
enforcement when the Agent can change permissions. Report the actual enforcement
level and avoid making an untrue isolation claim.

## Discovery at task entry

A Machine profile is not a snapshot of Organization access. Generated base AGENTS.md
instructs the agent, when entering a connected Organization, to use the installed CLI's shared discovery capability to identify
the active provider identity, accessible Organizations/repos, known local paths and
the permitted materialization procedure. It then reads the selected Organization's
AGENTS.md before work there. Base profiles never embed an Organization roster, its
instructions or private data. An Organization list is not authorization for all actions.

One provider probe serves CLI, Launchpad and Doctor. Its result separates provider
verification time/status and exact identity from checkout presence/path/health and
stale/offline metadata. Proposed result states include verified, denied, unavailable
and stale; cache is evidence with age, never a grant. Access for the exact mutation
is rechecked at the operation boundary. A provider outage prevents claims of fresh
rights; safe local inspection may continue under the applicable local boundary.
Revocation blocks unauthorized provider operations but does not delete local work.
Wrong identity, stale path or inaccessible repo leads to explanation and a legal
materialization route, not credential substitution or cloning another user's data.

## Profiles, evidence and assistance

The same senior marketing specialist may respond to assignments and hand over drafts,
or proactively coordinate authorized work. Expertise, collaboration/proactivity and
explanation detail are independent. Quality requires task-specific evals. "Worker"
is informal language for a Task Agent session, never an additional persona.
Persistent proactive work needs an explicitly owned runtime and triggers; instructions
alone do not create background execution. Existing scheduler/lifecycle capabilities
must be used with revocation and cancellation, not a new always-on profile service.

Marketplace is primarily comparison and selection; personalization uses the same
Machine-local settings/generation path. [Measurement](docs/profile-evidence.md) keeps
controlled benchmarks separate from optional field evidence. [Hosted assistance](docs/hosted-assistance.md)
defines advice, draft execution and publication without a second Organization authority.
Neither future capability exists in the proof. Commercial strategy stays with its owning
Organization; this public source contains the complete generic technical boundaries.

## Maker's first use

Accepted entry journey: obtain the small CLI utility, select a community-tested
profile, create a Lazurio Environment and use an existing Codex or Claude Code installation
with the maker's own model access. First value is transferring a versioned working
method/persona into an agent already in use. An Organization, hosted environment or
platform credits are not prerequisites. Empty Organization discovery is a valid
initial state, not an onboarding failure. The CLI profile selection and generation
use the same settings owner; a full marketplace backend is not needed for this path.
Exact packaging and profile acquisition UI remain proposals. A profile transfers
instructions, not proven competence or identical capabilities across harnesses.
Codex and Claude Code are the initial supported consumers; others are future extensions.

First work may use the user's own files or personal repositories in their own
Personalspace. No Organization or Open Connector is required; external integrations
are optional through supported tools and the applicable access boundary. Company
repositories still belong to their Organization; another user's Personalspace
is never an onboarding fixture or import source.

## Technical founder: local preparation before GitHub

Both local entries are first-version priorities. The founder can prepare a useful local
organization/project with modules and Git history before creating or connecting a GitHub
account. [F6](docs/decisions.md#f6--two-priority-local-entry-journeys) explicitly proposes
how this accepted requirement changes the current Organization=GitHub model: owner-local
project preparation is distinct from a provider-bound Organization, with no invented
membership, roles or second ACL. The exact schema and canonical amendment remain pending;
this foundation does not implement either state or mutate existing installations.

Discovery starts by identifying the selected local scope. Maker Personalspace and
owner-local project work do not require a provider login. Connected Organization work
uses the live provider probe described above. CLI, Launchpad and Doctor share the same
binding-aware manifest/lifecycle contract: absent GitHub in an intentionally local project
is not a readiness failure, while a connected target with missing access remains denied.
Module local use validates ownership, license, manifest and required capabilities; remote
operations additionally require actual provider rights. A template cannot silently attach
a remote, enable hosting, grant access or start a paid service.

Explicit later binding inventories all affected local repos and work, previews exact
remote destinations/visibility and preserves history and files. Nonempty remote conflicts,
wrong accounts, revocation and partial completion have recovery gates in F6 and acceptance.
There is one project data owner throughout; connecting GitHub neither unlocks local code
nor deploys an app. Continued local use is allowed; team collaboration remains under the
connected provider contract rather than local role emulation.
