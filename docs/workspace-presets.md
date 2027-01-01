# Workspace presets

Status: **local preset model implemented (2026-09-22, names, derivation and
adoption accepted by Matěj); typed owner requests remain accepted direction.
The Automated preset (`hosted-organization-steward`, decision 0169, 2026-09-30) is proposed and implemented locally
and derived from the handover value `automation` (Machines #277, pinned to its pull
request head until it merges). New preset choices are narrowed to the stated
assignment (issue #107). The services Environment of a server, Služby serveru (root
decision 0209), derives the Team preset from the handover value `services` and is a
work Environment to users ([F10 amendment of 2026-10-19](decisions.md#f10--workspace-presets-and-typed-owner-requests),
pending the Machines re-pin). A public Environment has the [Try overlay preset](#the-try-overlay-preset-a-public-environment)
over its recorded preset (F55's addendum of 2026-10-20): a frozen record selected by
the handover's `entry.audience`, not a preset.**
See [decision F10](decisions.md#f10--workspace-presets-and-typed-owner-requests).

A workspace preset is a different concept from the application presets in
[module adoption](module-adoption.md#workspace-standards-and-versioned-presets--accepted-direction),
which produce a starting application inside an Organization. A workspace preset
configures one Lazurio Environment.

## What a preset is

A named, versioned, declarative composition, shipped as data in
`src/folder/presets.ts`:

| Field | Meaning |
| --- | --- |
| Machine kinds | Which handover kinds the preset is allowed on (`workstation`, `personal-vm`, `workspace-vm`) |
| Composition | The fixed profile axes the preset pins: `access` and `purpose` |
| Defaults | Initial `locale` and `detail`; the user may change them |
| Personalspace policy | `present` (intimate, one user) or `never` (Organization-owned Machine) |
| Provider identity | The user's own sign-in, the brokered Organization identity, or the own account of the Autonomous Environment's agent |
| Enabled surfaces | Which installed surfaces are offered, for example Launchpad, hosted entry and Lazurio MausBot |
| Supervision policy | Session-scoped applications or the OS service manager |
| Bot team | `null`, or the defaults Lazurio MausBot starts the bots of an Autonomous Environment with ([Automated preset](#the-automated-preset-automated-environment)) |

A preset carries no scripts, no infrastructure and no authority. An unknown preset,
an unknown version or an unsupported combination fails before any mutation. Only whole
presets are supported: editing a field does not create a new supported preset. Today
the composition, the defaults, the Personalspace policy and the Machine kinds are
consumed by the Folder Factory; provider identity, surfaces and supervision are
declared for the consumers that own them (the identity broker, hosted entry, the
application runner) and are not enforced by the preset itself. One consumer of the
provider identity is in the Platform: on the brokered preset (`hosted-organization-team`)
the curated gh sign-in and SSH key linking are refused and only a user's account
left signed in may be signed out ([gh on a Team Environment](environment-tools.md#gh-on-a-team-environment),
F19 addendum 2026-09-28); on every other preset the curated tools behave the
same. On the Automated preset that sign-in is the agent's account (below). The bot
team is declared for the service that runs Lazurio MausBot and rendered into the
Folder; Platform applies none of it.

## The presets

| Preset | Machine | User here | Provider identity | Personalspace | Organization repositories |
| --- | --- | --- | --- | --- | --- |
| `local` | The user's own workstation, no handover | The signed-in user | Own sign-in | Present | `organizations/<org>/` |
| `hosted-personal` | A user's ONE personal VM (`machine.kind: personal-vm`) | The Machine's Owner, with their Buddy | Own sign-in | Present and intimate | None mounted |
| `hosted-organization-personal` | An Organization-owned work VM assigned to ONE user (`workspace-vm`) | The assigned user | Own sign-in | Never present | `organizations/<org>/` |
| `hosted-organization-team` | An Organization-owned team VM, one OS account, several users (`workspace-vm`) | The connected Team member; the OS account is not a person | Brokered Organization identity; no personal credentials | Never present | `organizations/<org>/` |
| `hosted-organization-steward` | An Autonomous Environment (`workspace-vm`), decisions 0169 and 0207 | The one responsible user, an Organization Owner or Organization Admin; the agent the Organization entrusted with work, such as its Henry, works here with its bots | The agent's own GitHub user account (a bot account), signed in by that user | Never present | `organizations/<org>/` |
| `hosted-organization-sensitive` | A Sensitive Environment: an Organization-owned work VM for ONE user whose handover states `environment.type: "sensitive"` (`workspace-vm`), Machines plan LZD-0059 | The assigned user; agents only with Claude Code and the Organization's model | Own sign-in | Never present | `organizations/<org>/` |

The earlier names `hosted-private` and `hosted-team` were never implemented and were
renamed without compatibility.

A Sensitive Environment writes nothing to GitHub: no pull request, push or issue
(`writesToGithub` in `src/folder/presets.ts`, false there and on a public Environment).
Its catalog offers only the Environment's vault, not `gh` (`sensitiveTools` in
`src/tools/catalog.ts`), and its generated `AGENTS.md` and manual carry no pull-request,
push or issue work: they say that outputs go to the person and that Work Environments make
the code changes. The boundary is its network, which does not let it reach GitHub's write
paths; the texts only stay consistent with it. Whether it reads from GitHub (`lazurio
update`, the checkouts) is not decided here.

The person's own instructions for agents (root decision 0233, decision F14's addendum of
2026-11-06) exist on `local`, `hosted-personal` and `hosted-organization-personal`, where
one person works: the Folder renders them in `AGENTS.md` after the communication style, and
Settings → Komunikace agentů and `lazurio folder instructions` read and save them.
`hosted-organization-team`, `hosted-organization-steward` and a public Environment, whatever
preset its Folder records, have none (`ownInstructionsAllowed` in `src/folder/own-instructions.ts`).
Where the handover also names Buddy's folder, a person may write a text only for Buddy and one only
for Lazurio Chat threads beside them (`roleInstructionsAllowed`, #1710). On
`hosted-organization-personal` they belong to the Organization with the Environment.

## Derived from the handover, confirmed or explicitly overridden

The preset is derived from the typed fields of the root-issued handover
([machine handover](machine-handover.md)), never from a Machine name, hostname,
Team name, operator account or the recorded relationships. Platform never guesses.
The derivation is a function of one **assignment** value — is the work VM assigned
to ONE user, shared by a Team, an Autonomous Environment, or the
services Environment of a server? — and
`machine.kind`. Since Machines v0.12.61
the handover states the assignment as `owner.assignment`
(`{kind: "operator", github_login, github_id}` | `{kind: "team"}`, since Machines
#277 `{kind: "automation", github_login, github_id}`, and with DEV-6674
`{kind: "services"}`), copied from the reviewed owner
overlay and never inferred; when present it is **the only selector** between the
Organization presets other than the Sensitive one (`machineAssignment` in
`src/folder/presets.ts` reads it and nothing else). The handover's
`environment.type: "sensitive"` (Machines plan LZD-0059; present only on an
Organization work VM assigned to one person) decides before it and alone: such a
handover derives `hosted-organization-sensitive`. A free Environment's auth-sourced handover (root decision 0216) states
only `{kind: "operator", source: "auth"}`; the Platform reads its person from the
assignment receipt, by their Lazurio account with or without a GitHub account, and
derives the same presets from the resolved handover
([machine handover](machine-handover.md#free-environments-the-assignment-receipt-root-decision-0216)).

Two lists follow from the handover. **Allowed** presets (`allowedPresets`) depend on
the machine kind and the Environment's type: a Sensitive Environment's handover
allows `hosted-organization-sensitive` only, and no other handover allows it, so the
type is never chosen or dropped. A preset a Folder has recorded is valid within
them, so no existing Folder becomes invalid. **Selectable** presets (`selectablePresets`) are
what a new choice may take (issue #107): when the handover states
`owner.assignment`, only the preset it derives; otherwise the allowed ones.

| `owner.assignment` | Handover | Assignment | Derived preset | Allowed presets | Selectable (new choice) |
| --- | --- | --- | --- | --- | --- |
| — | No handover (workstation) | — | `local` | `local` | `local` |
| never present | `machine.kind: "personal-vm"` | one user | `hosted-personal` | `hosted-personal` | `hosted-personal` |
| `{kind: "operator", …}` | `"workspace-vm"`, with or without `owner.team` | one user | `hosted-organization-personal` | the three Organization presets | `hosted-organization-personal` |
| `{kind: "team"}` | `"workspace-vm"`, with or without `owner.team` | the Team | `hosted-organization-team` | the three Organization presets | `hosted-organization-team` |
| `{kind: "automation", …}` | `"workspace-vm"`, with or without `owner.team` | an agent of the Organization, one responsible user | `hosted-organization-steward` | the three Organization presets | `hosted-organization-steward` |
| `{kind: "services"}` | `"workspace-vm"`, with or without `owner.team` | the server's services; Organization Admins enter, nobody is named | `hosted-organization-team` | the three Organization presets | `hosted-organization-team` |
| `{kind: "operator", …}` with `environment.type: "sensitive"` | `"workspace-vm"` | one user | `hosted-organization-sensitive` | `hosted-organization-sensitive` | `hosted-organization-sensitive` |
| absent | `"workspace-vm"` without `owner.team` | one user | `hosted-organization-personal` | the three Organization presets | the three Organization presets |
| absent | `"workspace-vm"` with `owner.team` | **ambiguous** | none: explicit `--preset` required | the three Organization presets | the three Organization presets |

The narrowing follows decision 0168: a Work Team Environment works in GitHub only
through the Organization bot, and an explicit Work or Automated preset there would
re-open a user-account sign-in (the user's own account or Henry's); the
same holds for the Team or Work preset on an Automated Environment, and for the Team
or Automated preset on one user's work VM. No transition allowance keeps the
Automated preset selectable on an `operator` handover: the handover now states
`automation` directly.

Služby serveru (`services`, root decision 0209) take the Team preset because they
act on GitHub exactly as a Team Environment does: only as the Organization's
brokered identity, with a named user publishing (root decision 0209 addendum
(c)). The preset is the composition, not the words users read: to them Služby
serveru are a work Environment by that name, never a Team one, so the shell, Toto
Prostředí and Obecné take their kind from the binding
([the services Environment of a server](machine-handover.md#the-services-environment-of-a-server-root-decision-0209)).

The ambiguous row remains only for handovers without `owner.assignment` (an older
Machines release, or an owner that declares none). A Team alone is not a fact about
assignment: an Organization may model an individual user's work VM as a GitHub
Team named after the user (found on the first real canary,
[evidence](evidence/presets-linux-arm64-2026-09-22.md)). No heuristic (such as
comparing the Team name with the Machine name) stands in for the assignment.

`lazurio machine folder-init [--preset <name>]` records the derived preset by default.
On an ambiguous handover it ends `blocked` with `reason: "preset-ambiguous"` and the
three selectable presets, before any write, unless the Folder is already adopted (an adopted
Folder already has its preset and re-runs report `already-adopted`). A `--preset` must
be selectable (a personal VM never takes an Organization preset and vice versa, and a
stated assignment offers only its derived preset; otherwise `preset-not-allowed` names
the selectable ones) and is recorded as an explicit choice unless it is the derived one;
on an ambiguous handover every choice is explicit. Every later change may end on the
recorded preset or a selectable one. The rendered Owner line names
the handover's Team only under `hosted-organization-team`; the recorded binding keeps
the Team value untouched either way, and the rendered Assignment line states the
handover's `owner.assignment` exactly when it is present (`assigned to user
<login>` / `shared by the Team`).

<a id="the-steward-preset-automated-environment"></a>

## The Automated preset: Automated Environment

Decision 0169 (Lazurio root register) adds a fourth kind of Environment next to the
three of 0165: **Automated** (Automatizovaný); the Platform decision is
[F27](decisions.md#f27--the-steward-preset-for-the-automated-environment). Automated work of an Organization is
done by a bot team of the Organization's Henry in Lazurio MausBot, Lazurio's fork of
OpenMausBot. `hosted-organization-steward` is that Environment's preset.

**Whose Environment it is.** The kind is called Autonomous now ([0207](decision-register.md#0207--environment-kinds-and-the-personal-product-buddy)),
and the Organization's Henry is one example of the agent that works in it. The handover
names the responsible user, never the agent, so the rendered texts send the agent to the
Organization's `AGENTS.md` for who it is and what it may do. It is the Organization's Henry
only where that calls it so; an agent the rules do not mention has none of Henry's powers.
Those (0250) stand in a part of their own and hold for Henry alone
([F27's addendum of 2027-01-01](decisions.md#f27-addendum-of-2027-01-01-the-agent-of-an-autonomous-environment-is-not-always-henry)).
Where the list below says Henry's account, it is the account of the agent that works there.

- **Machine and user.** An Organization-owned work VM (`workspace-vm`) with one
  responsible user, an Organization Owner or Organization Admin, who configures the
  automation and answers for it. Only that user connects over SSH, for service
  interventions; colleagues work with Henry through GitHub. Personalspace is
  never present; Organization repositories are mounted under `organizations/<org>/`
  exactly as on the other Organization presets. The responsible user installs
  them with the ordinary content operation, under the live GitHub role of Henry's account:
  in Začínáme, where it starts by itself once the AI and GitHub are there, in
  Settings → Toto Prostředí, or with `lazurio organization install`; the
  Automated label neither grants Module Maintainer rights nor requires a hosting archive
  (F9 amendment of 2026-10-12).
- **Onboarding of a work Environment** (Matěj 2026-10-30, [F27's
  addendum](decisions.md#addendum-2026-10-30-matěj-the-automated-environment-has-the-onboarding-of-a-work-environment);
  root decision 0188's addendum of that day). The Automated Environment has
  Nastavení → Začínáme with its count, the line in Apps, the shell column's
  prompt, the tour, the content's start by itself and the content-before-AI rule,
  as `hosted-organization-personal` has them (`hasOnboarding` in
  `src/launchpad/first-run.ts`). Under the 2026-12-16 amendment, verify Henry's
  direct AI account (0169, 0181), then GitHub signed in as Henry and the
  handover's Organization. The optional steps follow.
- **Provider identity `persona-account`.** The own GitHub user account of the Organization's Henry
  (a bot account), one per Organization (not a GitHub App: a code owner, a requested reviewer
  and an assignee must be users). It is neither the user's account nor Lazurio for
  GitHub, which stays the identity of the Work Team Environment (0147, 0168). Every
  tool, T3 Code and every bot acts as that account and within its live GitHub rights.
- **Curated tools.** The curated gh sign-in and SSH key linking are offered, as on
  the Work presets: the responsible user signs in once with `lazurio tools login
  gh` or in the Launchpad (Tools), chooses Henry's account in the browser's
  device flow and links this Machine's SSH key to it. The user holds the account's
  two-factor authentication and recovery codes outside the Machine. Signing in the
  user's own account there is wrong by the rendered rules. The sign-in gate does
  not compare accounts (the handover names the user, not Henry) and grants
  nothing; since F27's addendum of 2026-10-30 Začínáme's GitHub step alone does,
  softly: gh signed in as the login of the handover's `automation` assignment
  (letter case ignored) is not done there, says that Henry's account
  belongs here and offers "Přepnout účet", which signs that account out and opens
  the sign-in again. Nothing else, no sign-in, tool or route, refuses anything by
  it. Composio and wacli behave as on a Work Environment.
- **Surfaces** `launchpad`, `hosted-entry` (which already carries T3 Code, as on every
  hosted preset) and `mausbot`, the Lazurio MausBot web app of the Machine (its
  link from the Launchpad is the [Lazurio MausBot entry](launchpad-development.md#lazurio-mausbot-entry),
  shown when the handover's entry records MausBot, not by this preset). **Supervision** by the OS service manager: the bots keep running
  without a session.

**Bot team.** The preset declares the defaults Lazurio MausBot starts the bot team of the
Organization's Henry with. The service that installs and runs Lazurio MausBot applies them as its
environment (a Machines workload today); Platform applies none of them, and the
user may change them in Lazurio MausBot. The Folder renders them into
`manual/this-machine.md` and a short section of `AGENTS.md`:

| Field | Lazurio MausBot setting | Default |
| --- | --- | --- |
| `workingFolder: "lazurio-folder"` | `OMB_DEFAULT_BOT_CWD` | The Lazurio Folder: new bots start there and follow its `AGENTS.md` cascade |
| `team` | Templates → Import (`POST /api/teams/import`) | `lazurio/teams/steward.openmaus.json` from the installed release: a leader named after the persona and three workers |
| `githubIntake` | `OMB_GITHUB_INTAKE=1` | The model-free intake under the Machine's `gh` account |
| `githubIntake.bot: "team-leader"` | `OMB_GITHUB_INTAKE_BOT` | The leader's name in the imported team (Henry; another persona renames it) |
| `githubIntake.scope` | `OMB_GITHUB_INTAKE_SCOPE` | `organization` |
| `githubIntake.owners: "machine-organization"` | `OMB_GITHUB_INTAKE_OWNERS` | The handover's `owner.organization` |
| `githubIntake.exclude` | `OMB_GITHUB_INTAKE_EXCLUDE` | The Organization's `infra` and `productionspace` repositories, as `<org>/<repository>` from its declaration |

The exclusion mirrors 0169's grant (write on workspace repositories including
Mission Control and the design system, not on infra and productionspace); the
`organization` scope already takes only repositories the account can push to, so the
account's live rights remain the limit and the list is not a grant. The team file is
in the Lazurio MausBot repository today; shipping it inside the release archive, so
an Environment imports it from the installed version without access to the
repository, is an open item of that repository (Lazurio/OpenMausBot#4). Which
approval level an unattended team may run on is an open security decision of
DEV-6632, not part of the preset.

**Derivation.** The kind comes from a typed handover value, never from names:
`owner.assignment` `{kind: "automation", github_login, github_id}`, naming the
responsible user exactly like `operator`. The vendored handover schema carries it
since Machines #277; `src/machine/binding.ts` projects it one member to one into the
binding (`{kind: "automation", githubLogin, githubId}`), which derives
`hosted-organization-steward`; any other kind still fails closed. On such a handover
the Automated preset is the only new choice. A work VM without a stated assignment may
still take it as an explicit choice. A work VM re-assigned to `automation` whose
derived preset was recorded is `preset-derivation-changed` on refresh; the user
takes the Automated preset with `lazurio machine folder-refresh --preset
hosted-organization-steward`, recorded with the new binding as `derived`. A Folder
that recorded the Automated preset explicitly (Platform #106, before #277) keeps it.

## The Try overlay preset: a public Environment

A public Environment is a work VM of the public reference Organization whose gateway
admits any Lazurio account (root decision 0204,
[decision F55](decisions.md#f55--a-public-environment-a-demo-onboarding-a-quiet-notice-that-it-is-public-nothing-to-sign-in-to));
try-01 is the one there is, and it is the last: entry without a tailnet is retired (decision 0246), the reference Organization is to have no public Environment and no Environment that admits any Lazurio account (decision 0204), and nothing further is built on this overlay, which goes when try-01 is retired. What it means inside the app is the **Try overlay preset**
(`tryPreset` in `src/folder/presets.ts`,
[F55's addendum of 2026-10-20](decisions.md#addendum-of-2026-10-20-the-try-overlay-preset)):
one frozen record that a reviewer reads in one place.

**Why a record over the preset, not a preset.** F55 rejected a preset of its own
(`hosted-public`) because a preset says how an Environment is assigned: it is derived
from `owner.assignment`, recorded in the Folder and composes the Folder, the tools and
the agents' texts. Being public is not an assignment. It is who the gateway admits,
decided by the Deployment Repo and Machines (the `public-account` admission, which
Machines projects to `entry.audience: "public"`). So try-01 keeps the preset its
assignment derives (Team), or the one an earlier adoption recorded (Work), with all of
its rules, and the overlay lies over it. The overlay is not in `presetNames`; it is
never recorded, offered, chosen or passed as `--preset`, and no Folder migrates. One
switch selects it, and `visitorPreset(machine)` is its one reader. `isPublicEnvironment`
and `githubIdentity` are thin readers of `visitorPreset`.

| Field | Value | Meaning |
| --- | --- | --- |
| `onboarding` | `demo` | Začínáme says what to try instead of a user's sign-ins |
| `githubIdentity` | `none` | No broker, no App and no user's sign-in; the Organization's public repositories are read anonymously and nothing is published |
| `withheld` | `integrations`, `tools` | Integrace and Nastavení → Nástroje answer as absent, pages and API. The vault is not withheld by the overlay: it follows the vault core. Trezor is there only where the core answers this Environment's own vault, the handover's `vault`, and is absent without it (plan DEV-6668 slice 6) |
| `notice` | `terms`, `privacy`, by language | The visitors' terms and privacy pages on lazurio.ai, which the gateway's entry card shows before entry; the app only reminds of them |
| `instructions` | `visitors` | The visitors' section of the generated instructions (plan DEV-6668 slice 5): in AGENTS.md and `manual/this-machine.md`, what Lazurio and this Environment can show, the rules of a shared Environment, publishing nothing and the terms; only on a public Environment, whatever the recorded preset |
| `fixed` | `preset`, `theme` | Nobody changes them, since every visitor shares them |
| `shownKind` | `team` | Users see a Team Environment, whatever the recorded preset; its vault has a Team Environment's rules too, so it adds no visitor (slice 6) |

Settings → Obecné shows the overlay as one fixed option, "Týmové Prostředí pro
vyzkoušení" / "Team Environment for trying Lazurio": a kind word with a qualifier, not
a fourth kind (root decision 0207). A profile change to another preset is
`preset-fixed`, in the Launchpad `409`, and the recorded preset with other communication
axes is an ordinary change. `machine folder-refresh`, run as the operator account, is
unchanged. On every Environment that is not public the overlay is absent and nothing
above applies.

## Immutable and mutable

| | Where it comes from | Launchpad |
| --- | --- | --- |
| Machine identity: kind, name, Owner (a user or Organization + Team), tailnet node | The handover, recorded at adoption as part of the **Machine binding**; immutable, except the Owner Organization `folder-refresh` corrects to the lower-cased `organization_key` ([F10, addendum 2026-11-11](decisions.md#f10--workspace-presets-and-typed-owner-requests)) | Shown only |
| Host (where the Machine runs, decision F10's addendum of 2026-11-01), assignment and relationships when the handover carries them, handover digest | The current handover; `machine folder-refresh` re-records them in the binding | Shown only |
| Preset | Derived, confirmed or explicitly chosen among the selectable presets; a recorded one stays valid within the allow-list | Changeable through the ordinary preview → apply profile change, to the recorded preset or a selectable one; fixed on a public Environment (the Try overlay) |
| Communication axes `locale`, `detail` | Preset defaults, then the user | Changeable through the same flow |
| Fixed axes `access`, `purpose` | The preset's composition | Not controls; a request whose fixed axes disagree with the preset is a blocked plan |

All six presets fix `purpose` at `human` (0169). The CLI fills it in when you supply
`--access`, `--locale` and `--detail`. An explicit value must match the preset.
A JSON profile must include all fields.

There is one change path. CLI (`profile-preview`/`profile-update --preset`), Launchpad
and a future typed owner request all send `{expectedRevision, preset?, profile}` to the
same use case; a preset that is neither the recorded one nor selectable is
`preset-not-allowed`, a profile that disagrees with the preset is
`preset-composition`, and on a public Environment any preset but the recorded one is
`preset-fixed`, all without a write. A handover rewrite enters the same planner
and transaction through `lazurio machine folder-refresh`, with the recorded preset and
profile and the re-projected binding of the same Machine
([refresh](machine-handover.md#refresh-after-a-handover-rewrite)); a preset recorded as
derived that the new assignment no longer derives is `preset-derivation-changed`, never
silently kept or switched. The profile change plans against the recorded binding and
cannot offer the newly derived preset, so the refresh takes it when the user
names it (`--preset`), and takes no other.

## Storage and ownership

`.lazurio/preferences.json` (schema 2) stores the **preset reference** (`name`,
`version`, `selection: derived | explicit`), the **Machine binding** (`null` on a
workstation; its identity immutable, the rest following the handover) and the profile, under the existing revision discipline
([migration and recovery](migration-and-recovery.md)). The optional top-level key
`tools` holds the enabled catalog tools
([F18](decisions.md#f18--enabled-tools-of-the-environment)); it is absent when nothing
is enabled and belongs to neither the preset, the binding nor the profile, so a preset
or profile change carries it forward unchanged. The optional key `toolNotes` holds the
user's notes for agents on required or enabled tools (F18 addendum) under the same
rules. The whole composition is
validated on every parse: a preset the recorded handover does not allow never parses.
The rendered `AGENTS.md`, the six files of `manual/` and the skills are a deterministic projection
of preset, binding, profile, enabled tools and the user's notes on them ([machine handover](machine-handover.md#what-the-folder-renders));
the manifest records one digest per generated file (schema 3; a Folder recorded at
schema 2, before the skills, gains them in its next upgrade, decision F14's addendum of
2026-10-14).

Do not extend the instruction axes in `src/folder/profile.ts` into a universal
infrastructure configuration. Those axes describe generated instructions. A preset
supplies their defaults and pins the fixed ones; it does not turn the profile renderer
into the owner of supervision or surfaces.

## Adoption of an existing Folder

`folder-init` adopts the Folder Machines delivers and the one real Machines already
have. The Folder owns exactly `AGENTS.md`, `manual/` and `.lazurio/` at the top level
(the agent manual of [decision F14](decisions.md#f14--agent-manuals-live-in-the-lazurio-folder)
is rendered into `manual/` by the same transaction as `AGENTS.md`; a foreign `manual/`
without recorded digests is refused by name).
`organizations/` and `personalspace/` may be non-empty and are never traversed, listed
beyond existence, moved or written; `launchpad.gen3.json` and
`launchpad.gen3.local.json` are tolerated by name (legacy files of the resident
Launchpad, decision F15: never read, never written, tolerance ends with it); any other top-level entry fails
closed naming that entry. Machines precreates an empty `personalspace/` on every work
VM, so an Organization preset (Personalspace never present) accepts an empty one and
refuses a used one — it deletes nothing and names the path. A re-run on an adopted
Folder reports `already-adopted` and changes nothing (a re-applied handover of the
same Machine included; `folder-refresh` renders what the rewritten handover changed);
a Folder adopted for a different Machine or with unrecognized state is refused by name.

## One choice, two effects, two owners

A user-facing "Machine profile" choice has two distinct effects:

| Effect | Owner | Examples |
| --- | --- | --- |
| Infrastructure custody and topology | The hosting engine | Placement, network, gateway, custody, recovery, OS account |
| Environment configuration | Platform | Preset reference, overrides, surfaces, supervision policy |

The hosting engine's reusable Machine profiles remain its own; Platform gains no
authority to redefine them. A managed Dashboard may present one choice and dispatch a
separate request to each owner. Neither owner applies the other's half.

## Typed requests with an expected revision — accepted direction

A managed service that wants to change Environment configuration sends a **typed,
resource-specific request**: for example "set preset reference", "update the product"
or "start this application". Each request carries the requester's identity, the
**expected local revision** of that resource and the requested change. The local state
already makes this possible: the preset reference and its revision live in
`.lazurio/preferences.json`, and "set preset reference" is exactly the
`{expectedRevision, preset, profile}` request above.

The local core validates the request, applies it through the ordinary use case (the
same one CLI and Launchpad use) and returns an accepted or rejected revision plus the
observed outcome. A concurrent local change is a **conflict**: the request is
rejected with the current revision, and the requester decides again. Cloud intent
never silently takes precedence over a local change.

There is no generic desired-state-to-Machine pipeline, no reconciler that converges a
Machine toward a remote document, and no second writer. Transport, authentication of
the requester and freshness of displayed observations remain open; self-hosted
Environments need none of this. No Dashboard request is built yet.

## Never part of a preset

Access grants, rosters, team membership, tokens, credentials, effective mandates and
analytics consent are never preset fields, defaults or side effects. A preset cannot
enable measurement ([profile evidence](profile-evidence.md)), grant provider access or
supply a mandate. `hosted-organization-team` requires the brokered identity *mode* as
a capability; the broker credential, its policy and the live GitHub Team grants stay
with their owners, and a missing capability is a diagnosis, never something the preset
provisions. Recording a preset enforces no access: placement never proves the Git
pusher.

## Provenance in the Machine identity

The handover has no selected-preset field and needs none: the preset is derived from
`owner.assignment` and `machine.kind`, and an explicit choice is recorded locally.
`relationships` (Machines v0.12.61) is recorded in the binding and rendered into
`manual/this-machine.md` and `AGENTS.md` when present; it never takes part in the
derivation and Platform enforces nothing from it. Henry's account (upstream
decisions 0156 and 0169) is not carried by the handover or the preset: the Automated
preset renders the rule (Henry's own account, signed in by the responsible
user), never an account name, and the `automation` assignment names only the
responsible user. If Henry's account must appear in
`lazurio.machine.json`, that is an **upstream schema change** in Machines followed by
a re-pin and conformance test here.

## Acceptance before a preset is offered

- `hosted-personal`: the private canary journey in
  [acceptance](acceptance.md#nearest-pilot-sequence) on a real personal VM.
- `hosted-organization-personal`: the same journey on a real work VM.
- `hosted-organization-team`: shared use by several users, conflict handling,
  attribution of every change to the Team through the brokered identity, and
  revocation on GitHub blocking the next provider operation. Live Team-grant
  verification in the broker is an external dependency under upstream decisions 0147
  and 0149.
- `hosted-organization-steward`: on a real work VM, Henry's account signed in
  by the user, Lazurio MausBot running with the declared defaults, a review on
  an exact head and an explicitly instructed publication completed through GitHub
  alone (the pilot of DEV-6632), and an idle team calling no model.

Unit tests prove derivation from `owner.assignment` (`operator` and `team`, with and
without `owner.team`) and the remaining ambiguous handover without it (blocked
`folder-init` with the exact reason, explicit choice recorded, adopted Folder
unaffected), that a v0.12.59-shaped handover derives exactly as before, the
allow-list and the selectable presets per handover shape (explicit `folder-init`,
profile change, Launchpad offer and refresh refusals; a recorded preset outside the
selectable set kept valid), whole-composition validation, adoption
(non-empty work directories, legacy files, foreign entries, idempotence, the
Personalspace conflict), conformance of both handover branches, the rendered document
per preset and language, and the Launchpad flow. A native run of `folder-init` on a
fresh Ubuntu 24.04 ARM64 VM with fixture handovers of all three kinds is recorded in
[evidence](evidence/presets-linux-arm64-2026-09-22.md); a real Machines-delivered VM
and a native Launchpad preset change are not proven. For the Automated preset, unit
tests prove its whole composition, that the four earlier presets are unchanged field
by field and render the same bytes (their snapshots and the template revision are
unchanged), derivation from a stored `automation` assignment with and without
`owner.team`, the fail-closed refusal of every other assignment shape, a synthetic
`automation` handover read and projected through the vendored #277 schema,
`folder-init` derived and explicit (handovers without assignment) with the rendered
identity of the Organization's Henry, bot team and publication rule, the refusal on a personal VM and of a used
`personalspace/`, the refresh after a re-assignment to `automation` with
`--preset`, the gh gate offering sign-in and key linking, and
the responsible user withheld from recovery evidence. No native run exists.
