# Machines handover consumer — limited Linux pilot

> **Approved target update, 2026-10-06 (root 0192, since 2026-11-14 decisions 0245, 0246 and 0247):** [Account and Environment access](environment-access.md) refines organizational admission: Lazurio membership and full/app grants, optional GitHub for visitors, Organization Admin approval of the exact Headscale device, and delegated same-Organization sharing. Conflicting older target statements below are superseded; implemented behavior and evidence remain baseline only until a qualified migration. No runtime changes in this documentation update.

Machines owns provisioning, networking, firewall, SSH and the infrastructure
gateway. Platform owns the environment inside the delivered Machine. This boundary
does not authorize deployment, restart, access changes or resident removal.

## One upstream contract

Machines writes `/etc/lazurio/lazurio.machine.json`, root-owned and non-shared,
after successful managed handover. Platform only reads it. The exact upstream
JSON Schema is vendored in `src/machine/lazurio-machine.v1.schema.json`. The pin is
Machines **#2386**, merge commit `5f74ca3266c2909765970cdb7715b8ecbf8871b4`
(SHA-256 `aac4f43c52d0d8d54ccab598e4129310411d8dfad21f5c95096ef65012e5e8d0`), which adds
only the optional `entry.mausbot.product` ([below](#the-hosted-entry-decision-f16)) and
forbids it on a personal VM; before that, the pin was
Machines **#2247**, source commit `047f8d216ba7a13e334b3f958f184fff154dc926`
(SHA-256 `5921d6f01644bfff4a7c674e7db42322d334973602f0de687cd8e3989abe16ca`), which adds the standalone Organization placement
[below](#standalone-organization-vms-0263). This source commit is on the upstream
review branch; it is not a Machines release and emits no new handover. Before it,
the pin was Machines **#2228**, merge commit `3d82e825fd953a45ff8fb08b4f86c8b55dd84427`
(SHA-256 `601b117098b94ffbd9fcfb0cd5c58a98b977552451b5fce2cbcf895c22883129`), which
makes `entry.buddy.profile` the constant `buddy`; before that, the pin was
Machines **#1899**, merge commit `74ca689840864e908f81d54191702caec254b764`
(SHA-256 `a321c9f76607078e90c56745e7d877aa46c4b7a58525aeabbb6e3589440587c9`), which
gives `entry.buddy` one form ([below](#the-hosted-entry-decision-f16)) and changed
descriptions only otherwise; before that, the pin was
Machines **#2120**, merge commit `7ab4b36e26f3e51a56d8bcff79749a3cf13beb25`
(SHA-256 `45bf0d2a67b369c377d5fd1dfbdd210d05d4ed7c0ff544c46633bc376b539658`), which
added only the optional `entry.chat_panel` ([below](#the-hosted-entry-decision-f16)) and
forbids it on a personal VM; before that, the pin was
Machines **#2070**, merge commit `00f6d6de5fdf741e2bb7219c0718d2085b465ee9`
(SHA-256 `19a87f46e75f91f88274a8c40142a40bad8a15310d6e8abb033b6bfd9235abda`).
Only the Organization branch can list services. Machines #2015 added the optional Organization root binding to the schema of #1897.
The earlier pin for Machines **#1099** was taken byte for byte from
its merge commit `440047ff4d3bc09794718a9631dbdc9a35d46339` (SHA-256
`057195b531c5ea012f7af8387d02da245fcb03bb4b94fc49ffa113affd251434`). Before it, the
pin was Machines pull request **#1072** (HumanAndMachine-ai/Machines#955, root
decision 0216), which added only the auth-sourced handover of a free Environment
([below](#free-environments-the-assignment-receipt-root-decision-0216)) to the schema of
Machines #1051 and changed nothing else, taken byte for byte from its merge commit
`67a6a6131315208f8f0d31b3ab33453a0fb210e5` (SHA-256
`1a4d7b92afd69f405289f57bb5941831e3c3d0e0a0f798e834b2b2bf6e3160cd`). Before it,
the pin was Machines pull request **#1051** (HumanAndMachine-ai/Machines#1040, decision
F70), which added only the optional member `access_service` on both branches
([below](#the-home-access-service-decision-f70)) to the schema of v0.12.211 and
changed nothing else, taken byte for byte from its merge commit
`100be6ada01c5bb9371548be631afb9308cd72ad` (SHA-256
`8a1d0734913e7064572b9fa4a6ef0c4070688f26a6975b68538d9e9187e81589`). Before that, the pin was
Machines **v0.12.211** (tag commit `a8726744ba1e5d9cf28f3045782e85a1f77564f6`, which
carries the merge of pull request **#948**, `44e9002e5f6e03d0b85227b4c5d360a13d97e68d`;
SHA-256 `ca5cdb767888826fe028e589ea120628a6d830552256cc0d141c0681e038addc`; root
decision 0192, addendum of 2026-10-26, now in decisions 0246 and 0247, plan DEV-6676), which added only a peer's
optional `environment`, `access` and `ssh.host_keys`
([below](#assigned-peers-root-decision-0192-addendum-of-2026-10-26)) to the schema of
v0.12.191 and changed nothing else. Before it, the pin was
Machines **v0.12.191** (tag commit `811b3f7c706331be4db931dbfa5913538e6db99b`,
which carries the merge of pull request **#811**, `3cc8e002be8840838a74d6ebd52c747a375b1ba1`;
SHA-256 `a23925e1da2da6e32acc1bcbfb4855dea02e6b2cf39f294cf7a2b2bfe1882bca`), which added
only the personal branch's optional `entry.buddy` ([below](#the-hosted-entry-decision-f16),
root decision 0210) and forbids it on the Organization branch, and changed nothing
else. Before that, the merge of Machines pull request **#664** into `main` (commit
`3c7d9fb00ca06ea7c30812e7e4e33c387b20be1d`, SHA-256
`587179a16dc61ed605479d98920024ac9087baf59b894c811ede715246a8944a`), which added only
the closed assignment branch `{kind: "services"}` and the optional Organization-branch
member `services`
([the services Environment of a server](#the-services-environment-of-a-server-root-decision-0209)).
Before that, the merge of Machines pull request **#633** into
`main` (commit `a9debf519e09d94f76a9ddacb866063996543262`, SHA-256
`85628496202a4b95ef6c1472e47caf4e0f13f406bc837e620480c04aac16ae38`), which added only
the optional `entry.browser.local_port` (LazurioPlatform#504). Before that, the merge of Machines pull request **#560** into
`main` (commit `a1cee4eea554348c5a51e4a71c4fa9325dfa8bfc`, SHA-256
`f6bb3b3d53273184714ca1fd9d5b6412c9f5e1e07002a0cd5d47b1cd1ccf60c4`), which added only
the optional `entry.audience` ([below](#the-hosted-entry-decision-f16), root decision
0204, decision F55) and changed nothing else. Before that, the merge of Machines pull
request **#543** into `main` (commit `de024c2735bb07b51ffb9bcb9e845e564bc1d2e9`,
SHA-256 `16ddb29441af003a31615674bfff539b193cb891c4b21f49235da1afc1acd7ec`), which
added only the optional `entry.sign_out` (Machines#358); before that, the pin was
Machines **v0.12.159** (tag
commit `8b66889bf4e00b111027f9b280423f4b9cdfcf4e`, the merge of pull request **#500**;
SHA-256 `76a058045be25b718caed8a04e533d67fa8666945bfa4fa0153d618bc4d78957`), which
added only the optional top-level member `vault`
([below](#the-environments-own-vault-decision-f53), DEV-6631 contract C2); before
that, the merge of
Machines pull request **#449** into `main` (commit
`30c2fcf8a77914b5a44c652265e927683b2b413c`, SHA-256
`fbbd159b8e6dfc8580a7b8460ddb4a2b2d3158a1b74ab2a420d8ff68005ae53f`), which added the
optional `entry.environment_relay` ([below](#the-hosted-entry-decision-f16), root
decision 0194, decision F45); before that, the merge of Machines
pull request **#398** into `main` (commit `b831308f153519747ebcb4d2d9690c1b9a865a9b`,
SHA-256 `475c5197b7c2d812dda960aa30f23a709837dca0560579e5c1c5d4f822d1506e`), which
added the optional `entry.browser` (decision F38); before that, the merge of
Machines pull request **#304** (commit `3d49ac09dd01868805bfb44bc1d99f8140d3bfe9`,
SHA-256 `b9f9a127bc50c290f99f8332120f0efe2ef42482815d1d79dda7810fb656cfd7`), which
added the optional `entry.mausbot`; before that, the merge of Machines
pull request **#277** (commit `e41eb68453f3f8a6568f99c523aeaaf8cfa5ea0a`, SHA-256
`0313169bb859aa7ee8372a96425c44e6b113bdeb4bcbd0bd490de76630f6479a`), which added the
third `owner.assignment` kind `automation` to the v0.12.93 schema. The previous pin was
Machines **v0.12.93** (tag commit `ab84f387f517dd6bd06b2af2939a9a746a02533b`, the
merge of pull request #243; SHA-256
`1ccce08bd774aea62367085b13bb4afcc8c443f07a4b645f0ae7ebcd16aaf09d`), which added the
optional `entry` to the v0.12.61 schema; its `origin_template` description says the
reader substitutes the gateway label of a module id, never the id itself. Adjacent
`schema-provenance.json` records the source version, pull request, commit, tag and
byte digest, and a test fails when the vendored bytes drift from it. Changes
originate in Machines, then the consumer is re-pinned and conformance tested. No runtime dependency on a private checkout. The test
fixtures are synthetic, not a customer's rendered identity.

The schema is a `oneOf` with exactly two branches, distinguished by `machine.kind`
and never mixing ownership between them. The Organization branch supports two
placements (0263):

| Branch | `machine.kind` | `owner` | `host` | `network` | `relationships` |
| --- | --- | --- | --- | --- | --- |
| Organization workspace VM | `workspace-vm` | `{kind: "organization", organization, organization_key?, organization_id?, root_repository?, team?, assignment?}` | `{kind: "virtualization-host", machine_id, custody_repository, provider}` or the provider-estate shape below | optional | optional, `zone: "work"` |
| Personal VM | `personal-vm`; `machine.name` is the DNS slug | `{kind: "principal", github_login, github_id}` | `{kind: "provider-estate", estate_id, custody_repository, record_path}` | required | optional, `zone: "personal"` |

`operator`, `installed` and `account` are shared; `operator.os_user` may differ from
`machine.name`. `MachineContext` in `src/machine/context.ts` is the union of the two
branches, and the conformance tests cover both with real-shaped fixtures.

### Standalone Organization VMs (0263)

Placement does not introduce another Environment kind. A standalone VM keeps
`schema_version: lazurio.machine.v1`, `machine.kind: workspace-vm` and its
Organization owner. Its host uses the existing provider-estate shape from the
personal branch, describing the higher administration and recovery boundary
without inventing a Proxmox host. These are the placement members of a complete
handover; the other required members stay as above:

```json
{
  "machine": { "id": "example-workspace", "kind": "workspace-vm", "name": "workspace" },
  "owner": { "kind": "organization", "organization": "example", "assignment": { "kind": "team" } },
  "host": { "kind": "provider-estate", "estate_id": "example-estate", "custody_repository": "Example/infra", "record_path": "machines/workspace.json" }
}
```

A standalone Organization handover **omits** `machine.vmid`; neither `null` nor
an invented number is accepted. It requires an explicit `operator` (with the
existing GitHub login/id fields) or `team` assignment. An absent assignment,
`automation`, `services`, an auth-sourced assignment and the `services` member
are refused. This slice supports Work and Team Environments; it does not add
free Environments or Server Services on standalone VMs.

The Proxmox shape still requires `host.kind: virtualization-host`, its original
host fields and `machine.vmid`. Existing personal handovers keep their original
host and required VM id. Existing documents need no conversion. Missing host
fields, mixed host shapes and incomplete documents are refused as
`machine-context-invalid` before Folder initialization.

The binding records `host: {kind: provider-estate, id: <estate_id>}` and validates
that same assignment when read back. Custody paths and the VM id are not binding
members. Preset selection still follows the assignment, and Folder rendering
shows the declared placement in both languages.

**Compatibility and order.** A producer must keep the existing shape for existing
placements and emit the new shape only after pinning a released Platform that
reads it. Older v1 readers reject it; they do not reinterpret a provider estate
as Proxmox. The file reader and CLI failure mapping from `v0.1.42`, exercised
from its unmodified source, return code 2 with the structured answer
`{kind: "blocked", reason: "machine-context-invalid", next: ...}` and guidance
to have the hosting operator verify the handover. This is a refusal, with no
handover write, rather than a crash. Upgrade the consumer before emitting the new
shape; do not make up infrastructure facts to pass an older schema. This PR
changes the reader only and publishes no release or deployment.

**Converted Organization roots (0251).** Only the Organization branch admits
`owner.root_repository` with `locator` and a positive integer `repository_id`.
It requires `owner.organization_id` and the locator must belong to that login.
The Folder records the pair as `owner.rootRepository` with `locator` and
`repositoryId`. A refresh can add the binding. Once recorded, both IDs must
survive every refresh, including a login correction. A renamed locator still
requires verification against the live repository and its declaration before use.
See [content recovery](content-sync.md) for the checks.
Machines #2015 reserves the format. Emission requires a compatible Platform release.

Two fields are new since v0.12.59, both optional, both closed shapes with no
defaults, and both copied into the Machine binding exactly as written (absent stays
absent, so a Folder adopted from a v0.12.59 handover still matches its handover byte
for byte). Neither is part of the Machine identity: both follow the current handover
through [`folder-refresh`](#refresh-after-a-handover-rewrite):

- **`owner.assignment`** — Organization branch only; the personal branch refuses it.
  `{kind: "operator", github_login, github_id}`, `{kind: "team"}`, since Machines
  #277 `{kind: "automation", github_login, github_id}` (the responsible user of
  an Automated Environment, decision 0169, never the persona) or, pending the re-pin
  above, `{kind: "services"}` (the services Environment of a server, root decision
  0209, which names nobody), authored per guest in
  the owner Deployment Repo and copied by Machines, never inferred from names, Team
  names or Team size. It is **the** selector between the Organization presets, and
  when present the only preset a new choice may take is the one it derives
  ([workspace presets](workspace-presets.md#derived-from-the-handover-confirmed-or-explicitly-overridden)).
  The binding records `automation` as `{kind: "automation", githubLogin, githubId}`
  and `services` as `{kind: "services"}`. Every match on the kind in the Platform
  ends in one compile-time guard (`unknownAssignment` in
  `src/folder/machine-binding.ts`), so a further kind fails to compile wherever it
  is not handled, and any other kind in a handover or a stored binding fails closed.
- **`relationships`** — `{zone, peers[]}`: this Machine's tailnet peers from its own
  point of view, derived by Machines only from the home Conglomerate Host grants that
  name its Headscale node; omitted when the Deployment Repo declares no home
  Conglomerate Host. `zone` is the zone of the branch (`work` / `personal`,
  decision 0246). Each peer is `{name, kind, zone, organization, ssh, https}`: the
  Headscale node name; `personal-vm` | `workspace-vm` | `client-device` |
  `conglomerate-host`; the peer's zone or `null`; its lowercase Organization login or
  `null`; `ssh` as `{host, user, direction}` (MagicDNS name, OS account or `null`,
  and `outbound` | `inbound` | `both` for TCP 22 relative to this Machine) or `null`;
  and `https`, the peer's gateway hostnames reachable from here over TCP 443. Names
  and public identity only: no node ids, machine keys, tailnet addresses, private keys
  or credentials. Platform renders it and enforces nothing; Headscale does. Pending
  the re-pin above, a peer whose edge a rule opens also carries `environment`,
  `access` and `ssh.host_keys`, all three or none
  ([assigned peers](#assigned-peers-root-decision-0192-addendum-of-2026-10-26)).

One field is new in 0.12.93, optional on both branches, closed and without defaults:
**`entry`**, how the Machine is entered through its workspace gateway
(`launchpad`, `t3code`, `modules`). It is projected into the binding member by member
and is not part of the identity either; see [the hosted entry](#the-hosted-entry-decision-f16).
A handover without it reads, projects and renders exactly as before.

For older handovers the reader applies F32 point 4 in memory. It omits only
valid retired service records before checking the entire result against the
current schema. Organization services retain their order. A previous personal
list disappears only when empty or holding its one permitted record. Neither
branch accepts a service list on an Auth assignment. Unknown kinds, malformed
items, oversized lists and unrelated schema errors still reject the document.

The fingerprints in `src/machine/handover-services.ts` come from the schema at
Machines commit `c71c477e5465a66555ba2c4ab7480c8962db4371` (#2015).
For each Organization kind removed in #2070, hash the UTF-8 string with SHA-256.
For the personal record hash the UTF-8 JSON array of the previous schema's
`id`, `kind` and `repository` constants in that order, without whitespace.
The reader checks the port separately. It never rewrites the file. Inspection
shows the projected context and the SHA-256 digest of the original bytes.

The consumer rejects duplicate keys, unknown fields, invalid UTF-8, documents over
1 MiB, unsafe file ownership/modes, links and noncanonical parent custody. The
schema is bundled into standalone builds. Validation never coerces values, adds
defaults or fetches references. Missing context is not manufactured from hostnames,
environment variables or directory names.

`owner`, `team`, `host` and `network` describe context, not permission. `account`
remains null; a future Lazurio Account login does not change that until the upstream
contract defines the field ([hosted entry](hosted-entry.md)). Organization/provider binding, revision and live access must come
from the owner/provider; a slug is not a repository URL or access grant. Inspection
output contains private context: keep it in the owner's scope, not public logs.

## The operator is an OS account, not a person

`operator` names the OS execution account that owns the Lazurio Folder on this
Machine. It is not necessarily a person, and the consumer never treats it as
one. Reconciled 2026-09-19 with [decision F2](decisions.md#f2--private-and-team-hosted-workspaces);
this section is accepted direction, and the implemented consumer below remains the
narrow Linux/remote/human pilot entrypoint.

- **Private hosted workspace:** one user uses the operator account and signs in
  with their own provider identity inside it.
- **Team hosted workspace:** the operator account is shared by the users who
  connect. It must never acquire anyone's personal credentials, sessions or
  Personalspace. Its provider identity is the brokered Organization identity; `team`
  in the handover is context for that, not a grant and not a roster.

The handover has no selected-preset field and needs none. The
[workspace preset](workspace-presets.md) is derived from its typed fields only:
`personal-vm` → `hosted-personal`; `workspace-vm` with `owner.assignment.kind`
`"operator"` → `hosted-organization-personal`, `"team"` → `hosted-organization-team`,
`"automation"` → `hosted-organization-steward`, `"services"` →
`hosted-organization-team` ([below](#the-services-environment-of-a-server-root-decision-0209)).
`owner.assignment` is the only selector between the Organization presets; when it
is present nothing else is read, and a new choice (`--preset`, a profile change, the
Launchpad) may take only the derived preset; a preset the Folder already recorded
stays valid, and rerunning the `folder-init` that adopted the Folder reports it
`already-adopted` instead of refusing that preset (issue #107). A `workspace-vm` handover **without** it proves only
one side: without `owner.team` it is one user's (`hosted-organization-personal`,
as before v0.12.61); with `owner.team` it is ambiguous, because an Organization may
model one user's VM as a Team named after them, and Platform derives no preset
from it. Never from the Machine name, the hostname, the Team name or the operator
account, and never from `relationships`. For such a handover the Machines resident
role passes the preset from the owner infrastructure. `folder-init` records the
derived preset, or an explicit `--preset` the handover offers, in the Environment
configuration together with the **Machine binding** (kind, name, owner, team,
assignment, tailnet node, host, relationships, entry and the handover digest).
Machines does not rewrite the identity; a Folder adopted for a different Machine is
refused, never rewritten. Identity is kind, name, Owner (Organization and Team, or
a user) and tailnet node, and it is immutable; the host is not part of it
([decision F10, addendum 2026-11-01](decisions.md#f10--workspace-presets-and-typed-owner-requests), #759). Machines rewrites the handover
on every apply (`installed`, the declared assignment, the derived relationships), so
the document digest is not identity: a re-apply of the same Machine keeps the Folder
adopted. The rest of the binding is handover-derived content, not a choice of the
user: `lazurio machine folder-refresh` re-records it from the current handover
and re-renders the generated files, keeping the recorded preset and profile.

A repeated infrastructure apply must preserve the Machine identity, the Folder
content and the Platform-selected product version; Machines does not reselect the
version after handover, and Platform does not rewrite the identity.

**A server move** gives the same guest, with its disk, name, Owner and tailnet
node, a new virtualization host: the first apply after the move answers
`already-adopted`, then `folder-refresh` records the new host like the rest of the
handover-derived binding. A handover with another kind, name, Owner or tailnet node
is another Machine and stays `folder-binding-changed`, with one exception: a work
Environment whose handover names the Owner Organization by another login with the same
`owner.organization_id` as the Folder recorded, and whose identity is otherwise the same, is
the same Machine (a rename on GitHub, #1281); `folder-refresh` records it and says so with
`"bindingCorrected":"owner-renamed"`
([F10, addendum 2026-11-27](decisions.md#f10--workspace-presets-and-typed-owner-requests),
which retires the correction by `owner.organization_key` of the addendum of 2026-11-11).
A copy of the guest on
another host with the same name, Owner and tailnet node is not told apart by the
binding; Machines keeps one Machine on one host (one lane roster per guest, the old
copy released and fenced before the new server applies; Machines#1016).

## Consumer commands

Run the installed CLI as the declared operator, not root. This is the exact command a
Machines resident role calls after handover:

```sh
lazurio machine folder-init
```

For a handover without `owner.assignment` that names a Team (`owner.team`), the
resident role passes the preset from the owner infrastructure, because the handover
does not decide it:

```sh
lazurio machine folder-init --preset <hosted-organization-personal|hosted-organization-team|hosted-organization-steward>
```

It reads the handover, derives the preset, adopts the Folder and prints one JSON
object: `{"kind":"initialized","revision":1,"preset":{"name":…,"version":1,"selection":"derived"},"machineContextDigest":"<sha256>"}`
on first use; `{"kind":"already-adopted","revision":<n>,"preset":{…},"machineContextDigest":…}`
on a re-run, which changes nothing; or exit status 2 with
`{"kind":"blocked","reason":…,"entry":…,"next":…}` where `reason` is one of
`folder-foreign-entry`, `folder-layout-missing`, `folder-personalspace-conflict`,
`folder-state-unrecognized`, `folder-binding-changed`, `folder-directory-shared`,
`preset-not-allowed`, `preset-ambiguous` or a Machine context code. `preset-ambiguous`
is the Team-bearing handover without `owner.assignment` and without `--preset` on a
not yet adopted Folder:
`{"kind":"blocked","reason":"preset-ambiguous","allowed":["hosted-organization-personal","hosted-organization-team","hosted-organization-steward"],"next":…}`;
a re-run on an adopted Folder is never ambiguous. Optional `--preset <name>` picks another preset the handover
offers (recorded as an explicit choice): on a handover that states `owner.assignment`
only the derived one, so any other is `preset-not-allowed` with `allowed` naming it;
without it any preset of the machine kind; optional `--locale` and `--detail`
override the preset's defaults and stay changeable in the Launchpad.
`lazurio machine inspect` prints the validated handover and its digest.

### Refresh after a handover rewrite

`folder-init` on an adopted Folder changes nothing, and the profile commands carry the
recorded binding forward, so a handover rewritten with a new peer (for example the
user's work VM added to the personal VM's `relationships`) never reached
`AGENTS.md` or `manual/this-machine.md` in v0.1.2. The Machines resident role runs,
as the declared operator, after every handover write on a Machine whose Folder exists:

```sh
lazurio machine folder-refresh
```

The user's `lazurio update` runs the same command itself, after it activates a version
and when it finds nothing newer, whenever the Folder records an older template revision
than the active version renders
([F17's addendum of 2026-10-30](decisions.md#f17--operator-tools-belong-to-the-operator-the-rollout-pins-the-baseline-and-repairs)).
It is the same command with the same lock and answers; the role's own runs do not
change.

The handover, the operator and the Folder are bound exactly as for `folder-init`, and
no caller-held revision is needed: the refresh keeps the recorded choices and plans
under the Folder lock from the revision it finds. Its one option, `--preset <name>`,
takes the preset the current handover derives after `preset-derivation-changed`
(below); it records that preset with the new binding in the same revision, as
`derived`, and refuses any other preset with `preset-not-allowed` (issue #107). It requires the same Machine identity (`folder-binding-changed` otherwise),
re-projects the binding from the current handover and plans with the recorded preset
and profile through the one Folder change planner and transaction that
`profile-update` uses: every owned output is checked against its recorded digest, all
are staged, replaced and archived as `history/revision-<n>`, and the revision is
bumped. It prints one JSON object with `machineContextDigest`:

| Result | Exit | Meaning |
| --- | --- | --- |
| `{"kind":"refreshed","revision":<n>}` | 0 | The rendered files changed; revision `n` records the new binding |
| `{"kind":"refreshed","revision":<n>,"bindingCorrected":"owner-renamed"}` | 0 | Revision `n` records the Owner Organization by the new login the handover names, on a work Environment whose Folder recorded the same `owner.organization_id` the handover names and whose identity is otherwise the same: a rename on GitHub ([F10, addendum 2026-11-27](decisions.md#f10--workspace-presets-and-typed-owner-requests), #1281). Without a recorded id, or with a missing or another live id, a new login is `folder-binding-changed`, whatever `owner.organization_key` says. `folder-init` on such a Folder answers `already-adopted` with `"bindingCorrection":"owner-renamed"` and writes nothing |
| `{"kind":"refreshed","revision":<n>,"bindingRebound":"handover-digest"}` | 0 | The handover was rewritten where the Folder renders and records nothing else (only `installed`, for example): revision `n` records its digest alone, every generated file keeps its bytes, and `doctor`'s `machine-binding` is `ok` after it ([F10, addendum 2026-11-12](decisions.md#f10--workspace-presets-and-typed-owner-requests), issue #111) |
| `{"kind":"unchanged"}` | 0 | The Folder already records the current handover's digest, and the handover renders the same bytes and declares the same entry and relationships; nothing is written, the recorded binding and revision stay. A changed entry is recorded (`refreshed`) even when no rendered text names the changed value, because the Launchpad acts on it; so are changed relationships, because the binding's relationships follow the handover and an [assigned peer's](#assigned-peers-root-decision-0192-addendum-of-2026-10-26) access and host keys are rendered nowhere in the Folder. On a personal Machine either answer adds `environmentSsh` ([assigned peers](#assigned-peers-root-decision-0192-addendum-of-2026-10-26)) |
| `{"kind":"blocked","reason":"folder-not-initialized",…}` | 2 | No Folder state: run `folder-init` first; nothing is created |
| `{"kind":"blocked","reason":"drift","path":…}` / `"unsafe-path"` | 2 | An owned file was edited, removed or replaced by a link; it is named and never overwritten, nothing is written |
| `{"kind":"blocked","reason":"folder-binding-changed",…}` / `"folder-state-unrecognized"` | 2 | Another Machine's handover, or pending/unrecognized state |
| `{"kind":"blocked","reason":"preset-derivation-changed"}` | 2 | The Folder's preset was derived and the handover's assignment now derives another one; take it with `lazurio machine folder-refresh --preset <derived preset>`. The profile change cannot: it plans against the recorded binding, which offers only the old preset |
| `{"kind":"blocked","reason":"preset-not-allowed"}` | 2 | `--preset` is not the preset the current handover derives; nothing is written |
| `{"kind":"blocked","reason":"template-upgrade-required"}` | 2 | The Folder was rendered by a newer (or unknown) template revision than this product renders; nothing is downgraded, see below |
| Machine context codes | 2 | As for `folder-init` |
| `{"kind":"blocked","reason":"folder-busy","retryable":true}` | 2 | Another Lazurio operation still holds the Folder's lock; nothing is written, and the same command may simply be run again |
| `{"kind":"failed","reason":"internal"}`, stderr `Folder operation failed…` | 1 | Operation failure; an interrupted refresh is completed with `lazurio profile-resume --folder ~/Lazurio --target-revision <n>` |

**One JSON in every outcome (issue #655).** `folder-init`, `folder-refresh` and
`inspect` print exactly one JSON object on stdout whatever happens, because the
Machines resident role reads exactly one; text for people goes to stderr. Right after
an upgrade the role runs `folder-init` beside the Launchpad that `install` has just
restarted, and the Launchpad's own short reads of the Folder hold its lock for
moments. The adoption check of an already adopted Folder is a read, so it waits for
such a holder, at most 30 seconds (`adoptionReadWaitMs`), and then reports
`already-adopted` as before. A lock still held after that is `folder-busy`, named as
retryable. Before this, the check refused at once, and the busy refusal left the
command with exit 1, empty stdout and only the failure text on stderr.

The running Launchpad reads its entry only when it starts. So a `refreshed` answer
that recorded a different entry than the Folder held before also restarts the
supervised Launchpad (the installer's `lazurio-launchpad.service` of this base that
starts this Folder) and waits until it answers with the active version, as an update
activation does. Modules, T3 Code and Codex keep running. The answer then carries
`"launchpad"`:
- `restarted`;
- `restart-failed`: the Folder is refreshed, and the unit keeps restarting on its own;
- `not-supervised`: no such unit, and the Launchpad takes the entry at its next start.

An unchanged entry restarts nothing and adds nothing to the answer (decision F38,
addendum 2026-10-06).

A top-level entry the Folder neither owns nor tolerates stops no refresh, profile
update or `profile-resume` (decision F10's addendum of 2026-11-03): the shared
transaction never reads, writes or moves it, in a hosted Folder as on a workstation,
because its outputs are owned paths only. Adoption and initialization recovery keep
refusing it by name (`folder-foreign-entry` above). A hosted Folder reports such
entries instead: `lazurio update` and `update status` add `folderForeignEntries`
(the Folder and the names, or `unreadable` when the top level cannot be listed),
and `lazurio doctor` warns with `folder-top-level` `foreign-entries` (or
`top-level-unreadable`), because work products belong in `~/Documents/<task>/`.
The reader moves only their own entry and tells the user about anyone else's.

The Launchpad shows the refreshed binding on its next read; an open panel holding the
old revision gets `stale-revision` on apply, as after any concurrent change. The
refresh re-renders what the handover changes, and everything when the active product
renders a newer template revision than the Folder records: after Machines installs a
release with new templates, the role's next `folder-refresh` is `refreshed` with the
new `AGENTS.md` and `manual/`, provided no generated file was edited (otherwise `drift`
and its path, nothing written). After the user's `lazurio update` the update has
already run this refresh, so the role's next one is `unchanged`, or `blocked` for the
same reason the update named. A Folder rendered by a newer revision than the active
product stays `template-upgrade-required` and is never downgraded
([F14](decisions.md#f14--agent-manuals-live-in-the-lazurio-folder)). There is no
program rollback any more ([product update](update.md), change of 2026-09-28), so an
active product older than the Folder's revision arises only on an installation that a
release before that change rolled back; the newer Folder keeps its files intact, and
only `folder-refresh` and profile changes answer `template-upgrade-required` until a
product at least that new is active again. Machines records it as a finding, not a
failure.

A wrong invocation (unknown option, duplicate or invalid choice, unknown preset)
prints the `machine` help on stderr and exits 2 before any filesystem access.

**Precondition for the Machines resident role:** `~/Lazurio`, `organizations/` and
`personalspace/` must be owned by the operator and not group- or world-writable
(create them with mode `0755` or `0700`, as `workspace_baseline` does). Ubuntu's
default umask `0002` makes a directory created by hand `0775`; `folder-init` then
refuses before any mutation with `folder-directory-shared` naming the entry
(`.`, `organizations` or `personalspace`), and `chmod g-w,o-w` on that path
fixes it. Found on the native run of 2026-09-22
([evidence](evidence/presets-linux-arm64-2026-09-22.md)).

It binds the declared user/home to the actual UID's Linux NSS record (not
`$USER`/`$HOME`) and requires `operator.lazurio_root` to be that user's
`/home/<user>/Lazurio`. The wire name remains `lazurio_root`; the product concept is
**Lazurio Folder**. There is no CLI override for the production identity path or UID.
The one other place a handover can be read from is a FIXTURE build's, which is never a
release: the compiled product of a test carries, as a build define, an empty directory
to read it under, so that it never reads the host's (`FixtureBuild.machineRoot`). No
flag or variable reaches it either.

The Linux base system must provide root-owned `/usr/bin/getent`; it is called
without a shell, with a fixed `passwd <uid>` query and sanitized environment.
Missing/unsafe resolver or ambiguous output stops as `machine-operator-unavailable`.

`folder-init` and `folder-refresh` then run only in the installed product (decision
F68, #782). That is a built identity, not a fixture build, whose running file
(`/proc/self/exe`, resolved) is `versions/<its version>/lazurio` under the trusted base
`<home from that record>/.local/share/lazurio`, where the Machines role installs it.
`XDG_DATA_HOME` and every other variable play no part. Anything else, a source run, a
test in process or a pull request's own build, stops as
`machine-not-installed-product` before the Folder or the home is read for writing, and
nothing is written. `inspect` only reads and is not guarded. The guard covers the code
under development reaching the live Folder by itself; it does not contain code that
runs as the operator and calls the installed product (F68, rule 4).
We deliberately do not use Bun 1.4.2 `os.userInfo()` here: native ARM64 qualification
observed that its username depends on the ambient environment. No dependency on
a separately installed Bun is introduced by the system account lookup.

### Adoption of the delivered Folder

The initializer adopts a canonical operator-owned Folder. The Folder owns exactly
`AGENTS.md`, `manual/` and `.lazurio/` at the top level. `organizations/` (required, owned,
non-shared) and `personalspace/` may already hold work: they are never traversed,
listed beyond existence, moved or written, and their paths, filesystem identities and
modes remain unchanged. `launchpad.gen3.json` and `launchpad.gen3.local.json` are
tolerated by name and never read. Any other top-level entry — a legacy `AGENTS.md`,
a `manual/` without recorded digests, a checkout, a note — stops initialization and is
named in the refusal. A symlinked or
group/world-writable work directory is refused as before.

`hosted-personal` requires `personalspace/` to exist. The Organization presets never
have a Personalspace: the empty `personalspace/` that the `workspace_baseline` role
precreates is accepted and recorded, a used one is refused by name and nothing is
deleted or moved. Presence is checked by existence and emptiness only, never by
listing names.

Initialization exclusively creates `.lazurio` and `manual/`, journals the preexisting
layout identities and writes the generated outputs (`AGENTS.md`, the six manual files,
the skill files in `.agents/skills/` and `.claude/skills/` with their directories)
and preferences/manifest exclusively, one receipt per created file. Two
initializers cannot both claim state. A re-run on an adopted Folder holds only the
ephemeral operation lock, compares the recorded Machine identity with the live
handover and reports `already-adopted`; another Machine's handover is `binding-changed`,
pending or unrecognized state is `state-unrecognized` (complete it with
`folder-resume` or diagnose). No Organization is cloned yet: owner binding and
module delivery remain separate pilot gates.

### What the Folder renders

`AGENTS.md` is a deterministic projection of the preset, the recorded binding and
the profile: which Machine this is and whose, how it is assigned when the handover
says so (`assigned to user <login>` / `shared by the Team` / the Automated
Environment's responsible user / Server services), who the user is
here, the Personalspace boundary, where Organization repositories live, the provider
identity mode and how work is done (including the two working rules of upstream
decision 0163: open questions go to GitHub Issues and do not stop the work, and
review findings are taken with judgment), with a pointer to the Organization's `AGENTS.md`
and to the agent manual in `manual/` ([decision F14](decisions.md#f14--agent-manuals-live-in-the-lazurio-folder)):
six documents in the Folder locale (`cs` or `en`, amendment of 2026-09-24) rendered from the same inputs, of which `this-machine.md`
carries the Machine, its preset and the zones of decision 0246. Its
`Relationships` section is rendered only when the recorded binding carries the
handover's `relationships`: one line per peer with kind, zone, Organization, SSH
host, account and direction, and HTTPS hostnames, plus one sentence that Lazurio
enforces none of it (Headscale does). Nothing is rendered when the field is absent,
and no persona is rendered. The Owner line names the Team only under
`hosted-organization-team`, unchanged by the assignment.
After a handover rewrite `folder-refresh` renders the current assignment and
relationships ([refresh](#refresh-after-a-handover-rewrite)).
The Launchpad shows the binding, including the assignment and a compact read-only
list of the peers, and lets the user change the preset (to the recorded one or a
preset the handover offers as a new choice) and the communication axes through the
ordinary preview → apply flow.

## The services Environment of a server (root decision 0209)

An Organization can assign a work Environment to host services. Users see **Služby serveru** ("Server services"). Only Organization Admins enter (decisions 0209 and 0245; Machines
`docs/server-services.md` §2, DEV-6674). Its handover states `owner.assignment`
`{kind: "services"}`, which names nobody; its `owner.team` is the GitHub Team whose
grants scope its brokered identity. Admission is the gateway's and is not in the handover. Only the Organization's Admins
enter, and an Organization Owner who is not an Admin does not (decision 0209). In GEN4
the Owner role never stands in for the Admin role for access, not even until the Admin role in
Lazurio Auth is deployed (decision 0245). Where the gateway still admits the Organization's `Owner` role in Lazurio Auth,
that is a deviation from these decisions which ends when the Admin role is deployed; the Platform derives nothing from it.
Machines writes the assignment, together with `services`, only for a pinned Platform
that reads them; until then it writes neither and the guest keeps the resident
Launchpad ([decision F10, amendment of 2026-10-19](decisions.md#f10--workspace-presets-and-typed-owner-requests)).

- **Preset.** `services` derives `hosted-organization-team`, and a new choice may
  take only that: Služby serveru act on GitHub only as the Organization's brokered
  identity (Lazurio for GitHub) and a named user publishes from them, exactly as
  from a Team Environment (root decision 0209 addendum (c), [F31](decisions.md#f31--a-team-environment-publishes-under-the-teams-identity)).
  So the curated gh sign-in and SSH key linking are refused, the GitHub sign-in
  pilot (F48) refuses the Environment, Začínáme asks nobody to sign in and the
  hosting prepares the content.
- **Words.** To users it is a work Environment named Služby serveru, never a Team
  one and never a fourth kind (root decision 0207). The shell document gives kind
  `work`, label "Služby serveru" or "Server services", no `assignee` and no
  `operator.login` (`environmentKind` and `environmentLabel` in
  `src/launchpad/shell-document.ts`).
  Toto Prostředí reads "Pracovní Prostředí se službami serveru" with "Admini
  Organizace" working there and "Služby serveru" as the assignment for
  support; Obecné names the Team preset it has the same way. The generated Folder
  states the assignment (only Organization Admins enter, the
  Team's rules hold, the name users know it by) and that the user is the connected
  Organization Admin.
- **Services.** The member `services` (each service's id, kind, productionspace
  repository and loopback page port) is accepted exactly as the schema writes it,
  recorded nowhere in the Folder, and read only by the catalog, only where the
  assignment is `services`: Productionspace lists every service that names a
  repository, and a service with a page opens it on this Environment's loopback in
  its Environment browser, also from `/service/<id>`
  ([F32's addendum of 2026-10-24](decisions.md#f32--teams-are-not-a-presentation-axis-of-the-launchpad-an-environment-is-one-workspace)).
  They are listed whether or not the Folder holds the owning Organization: where it
  holds none, under the owner as this handover names it (`organization_key`, else
  `owner.organization`), never as an installed Organization.
  The handover has no page path, so a port alone produces no link. The link from the server's other Environments
  waits for every guest's handover to name its server's services Environment
  (DEV-6674 phase 2).
- **Vault and recovery.** The vault follows the preset's kind: as in a Team
  Environment it adds and removes no user until a live answer of who may enter
  exists (DEV-6631 C4). Recovery withholds no user for it, since none is named.
- **Open (DEV-6674 S2.4).** Texts chosen by the brokered identity still say Team,
  such as the GitHub note of Nastavení → Nástroje ("Toto Týmové Prostředí pracuje v
  GitHubu přes Lazurio for GitHub …"), and pages whose words follow the shell's kind
  use the work wording, which does not say the Environment is shared. Telling two
  servers' Služby serveru apart waits for the wireframe.

## Assigned peers (root decision 0192, addendum of 2026-10-26)

The addendum makes SSH from an Osobní Prostředí into every Pracovní Prostředí
assigned to its owner in the same tailnet always on. The Osobní Prostředí knows each
target's host key from the records of the Organization that owns it, never from a
first connection (point (d)), and Lazurio writes these Environments' names into it
for agents and Buddy (point (e)). Machines #948 (released in v0.12.211, see
[above](#one-upstream-contract)) carries what that needs in the peers of the
personal VM's `relationships`: three optional members that come only together.

This is what runs today. In GEN4, under decision 0247, a short-lived certificate from
Lazurio Auth takes the place of the source Environment's key and the certificate authority's
host certificates take the place of host keys from the records; plain `ssh` keeps
working through the configuration Lazurio generates. Until that is deployed, the
members below and the files written from them stay as described.

- **`environment`**: the peer's Environment id `<machine>.<organization>`, two slugs
  joined by one dot, at most 96 characters.
- **`access`**: `"assigned"`. A rule opens this edge, not a reviewed device grant: the
  peer is a work VM of an Organization assigned to this personal Machine's owner.
- **`ssh.host_keys`**: one to four distinct closed `{type: "ssh-ed25519", key}`,
  `key` the base64 blob of the public key without type or comment
  (`^AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$`), from the Organization's records.

With them the peer is `kind: "workspace-vm"`, `zone: "work"` with an Organization,
and its `ssh` is an object with a named `user`, `direction: "outbound"` and
`host_keys`; without them its `ssh` carries no `host_keys`. The schema does not tie
them to the personal branch. The reader refuses anything else, and so does the
binding's parser, which records them as `environment`, `access` and `ssh.hostKeys`
in a fixed order (`name, kind, zone, organization, environment, access, ssh,
https`; `host, user, direction, hostKeys`). Absent stays absent: a peer without them
projects, records and reads back byte for byte as before.

**The gate.** Machines writes the members only to a Machine whose pinned Platform is
at least its gate, which stays unset until a Platform release with this reader
exists. A Platform that vendors an earlier schema refuses a handover carrying them,
as for `entry` and `vault`.

**Recorded and carried.** The Platform records the members and carries them through
`folder-refresh`, profile changes and `profile-resume`. They are context, not
authority. A refresh records a change of them even when nothing it renders changes,
so the recorded binding never stays behind the handover
([refresh](#refresh-after-a-handover-rewrite)), and recovery evidence withholds
`environment` as a name of the peer.

**What uses them (plan DEV-6676 P2).** Only a personal VM's binding, and only its
peers with all three members (`assignedEnvironments` in
`src/folder/machine-binding.ts`; the first of an Environment id wins), in two places:

- **The person's SSH config.** When the Folder records exactly this handover's
  binding, after a `folder-init` that answers `initialized` and after a
  `folder-refresh` that ends `refreshed` or `unchanged`, the Platform writes from
  that binding:
  - `~/.ssh/config.d/lazurio-environments.conf` (0600): a header line saying the
    Platform writes it, then per Environment `Host <environment>` with `HostName
    <ssh.host>`, `User <ssh.user>`, `HostKeyAlias <environment>`, `UserKnownHostsFile
    ~/.ssh/known_hosts_lazurio_environments`, `StrictHostKeyChecking yes`,
    `IdentityFile ~/.ssh/lazurio-environment-ed25519` (the Osobní Prostředí's one
    key, which Machines create in it), `IdentitiesOnly yes` and `ForwardAgent no`;
  - `~/.ssh/known_hosts_lazurio_environments` (0644): the same header, then
    `<environment> ssh-ed25519 <key>` per host key;
  - the line `Include ~/.ssh/config.d/lazurio-environments.conf` at the top of
    `~/.ssh/config`, before any `Host` or `Match` block, as OpenSSH needs for it to
    apply to every host. It is inserted once, when no such line is among the file's
    global lines; every byte of the person's file and its mode are kept, and a
    missing file is created 0600.

  A file at either of the Platform's paths without the header is the person's and is
  never overwritten or removed. A symlinked `~/.ssh`, `~/.ssh/config.d` or file,
  another account's file, a hard link and anything but a regular file are refused
  too. Each refusal changes nothing and is answered as `environmentSsh: {kind:
  "blocked", reason, path}` with the `~/` path, beside the command's own answer,
  whose exit code stays the same. **Without assigned peers** (below Machines' gate,
  or after the last assignment ends) the two files are removed when they are the
  Platform's and nothing is created; the `Include` line stays, since OpenSSH skips an
  `Include` that matches no file, and the person's config is not touched. Every file
  is replaced in one rename and only when its bytes or mode differ, so a second run
  answers `unchanged`. A `folder-init` that answers `already-adopted` writes nothing,
  since the Folder may still record an older handover until the `folder-refresh`
  that follows; any other Machine is left alone.
- **The personal Folder's `AGENTS.md`.** „Z tohoto Osobního Prostředí“ (From this
  Personal Environment), after the boundaries, lists `ssh <environment>` with its
  Organization per assigned Environment and says that Organization work belongs
  there under its own `AGENTS.md`, that the Personalspace, personal sign-ins and
  Buddy's memory stay here, and that a refused connection or a changed host key is
  for the user, never a pin to change. Its assignment is recorded, so the agent does
  not confirm it with the user. Every line that would contradict that says so too:
  the Boundaries' line on Organization work in `AGENTS.md`, and in
  `manual/this-machine.md` the line on confirming a peer before working on it and the
  line on where Organization work belongs. Each keeps the confirmation for every other
  work Environment. All of these render only with an assigned peer, and stay as they
  were without one.

Nothing else depends on them: no other generated file and no line of the Launchpad.
The SSH config's three files belong to the person's account, outside the Folder, so
the Folder's digests, drift check and recovery do not cover them. The read-only list
in Nastavení is the plan's later work (P4).

## The hosted entry (decision F16)

Since Machines 0.12.93 the handover may carry the Machine's **entry**, rendered by
Machines from the same route catalog as its gateway (Machines `docs/machine-identity.md`,
section Entry). Machines writes it only to a Machine that runs a Platform release that
reads it: a Platform vendoring the earlier schema refuses the whole handover.

```json
"entry": {
  "launchpad": { "external_origin": "https://launchpad.<vm>.<org>.lazurio.io",
                 "auth_check_url": "https://<vm>.<org>.lazurio.io/oauth2/auth",
                 "auth_cookie_name": "__Secure-lazurio-workspace",
                 "listen_port": 20000 },
  "t3code":    { "external_origin": "https://t3code.<vm>.<org>.lazurio.io" },
  "modules":   { "origin_template": "https://{module}.<vm>.<org>.lazurio.io" },
  "mausbot":   { "external_origin": "https://mausbot.<vm>.<org>.lazurio.io",
                 "listen_port": 4102 },
  "browser":   { "external_origin": "https://browser.<vm>.<org>.lazurio.io",
                 "listen_port": 4848 },
  "environment_relay": { "socket": "/run/lazurio-environment/relay.sock" },
  "sign_out":  { "path": "/.lazurio/sign-out" },
  "audience":  "public",
  "chat_panel": true
}
```

`mausbot` is optional and present only on a Machine that runs Lazurio MausBot
(DEV-6632, decision 0169; pending the Machines pull request that writes it, see
[the pin](#one-upstream-contract)). Absent, the Machine has no MausBot and the
Launchpad shows nothing for it. Its `product` is optional too: `lazurio-bots` where
Lazurio Bots runs in MausBot's place at the same origin and port (decision 0268), absent
where it is MausBot. Machines write it only for a Platform that reads it
(`PLATFORM_ENTRY_MAUSBOT_PRODUCT_MINIMUM`), and never on a personal VM or a free
Environment.

`browser` is optional and present only on a Machine whose gateway roster routes the
Environment browser's view (root decision 0191, [F38](decisions.md#f38--the-environment-browser-of-a-remote-environment-one-chromium-a-window-per-thread-a-view-behind-the-gateway)):
the view's origin and the loopback port the users' view service listens on (F39).
It is also the
signal the installer converges the browser's units on, and Computer Use on the same
screen ([F59](decisions.md#f59--computer-use-on-a-remote-environment-the-cua-drivers-daemon-on-the-screen-one-mcp-server-computer-for-every-agent)). Absent, the Environment has no
Environment browser. Its optional `local_port` (LazurioPlatform#504, F39's addendum of
2026-10-18) is the port of the gateway's loopback entry for the Environment browser
itself, which serves this Environment's own apps without a sign-in; with it the browser
resolves `*.<base>` and `<base>` (from `modules.origin_template`) to that port. It comes
from the merge of Machines pull request **#633** (commit `a9debf519e09d94f76a9ddacb866063996543262`), vendored byte for byte;
Machines writes it only for a Platform at least
`PLATFORM_ENTRY_BROWSER_LOCAL_MINIMUM`, since an earlier reader refuses the whole document.
Absent, the browser's flags are as before.

`environment_relay` is optional and present only on an Organization work VM that
declares its own identity at the Lazurio issuer (root decision 0194, Machines
`docs/environment-identity.md`): the unix socket, reachable only by the operator
account, on which the Launchpad asks the Dashboard for the Organization's settings
and posts what it applied, as this Environment (contract C3, decision F45). The
Environment's key and tokens stay with the gateway; the Launchpad holds no credential
for it. Machines writes it only for a pinned Platform at least its
`PLATFORM_ENTRY_ENVIRONMENT_RELAY_MINIMUM`, the first release that reads it. Absent,
this Machine has no relay and the Launchpad asks no Dashboard.

`sign_out` is optional and present only on a Machine behind the Platform Launchpad,
whose gateway serves the user's sign-out on the shell's origins (the Launchpad,
T3 Code, MausBot; Machines#358): exactly the path `/.lazurio/sign-out`. It ends the
Environment's gateway session and the user's Lazurio account session in this
browser and lands on the issuer's signed-out page. The Launchpad passes it into the
shell document as `signOut` ([F36's addendum of
2026-10-16](decisions.md#f36-addendum-of-2026-10-16-the-persons-sign-out-from-the-account-in-the-rail)),
a path, so the shell on T3 Code's and MausBot's origins opens it on its own origin
too. Machines writes it only for a pinned Platform at least its
`PLATFORM_ENTRY_SIGN_OUT_MINIMUM`, the first release that reads it. Absent, the
shell offers no sign-out.

`audience` is optional and present only on a work VM whose gateway admits any Lazurio
account (root decision 0204, Machines' `public-account` admission, which only the
platform's allowlist of public Organizations gets): exactly `"public"`. Its Environment
is public and shared by its visitors, so the Launchpad runs a demo onboarding instead of
Začínáme's sign-ins, the shell document says `audience: "public"` and its column head a
quiet notice, and Integrace, Trezor and Nastavení → Nástroje answer as absent
([F55](decisions.md#f55--a-public-environment-a-demo-onboarding-a-quiet-notice-that-it-is-public-nothing-to-sign-in-to)).
It grants nothing; the gateway's admission decides who enters. Machines writes it only
for a pinned Platform at least its `PLATFORM_ENTRY_AUDIENCE_MINIMUM`, the first release
that reads it. Absent, the Environment is not public. Since decision 0246 every
Environment is entered only through a tailnet, so `audience` lives only until the
reference Organization's shared visitors' Environment is retired (root decision 0204)
and goes with it (issue #944).

`chat_panel` is optional and present only on an Organization work VM whose Deployment
Repo permits Chat's own left panel: exactly `true`. The Launchpad then says
`chatPanel: true` in the shell document ([F36's addendum of
2026-12-23](decisions.md#f36-addendum-of-2026-12-23-a-chat-with-its-own-left-panel-draws-the-shells-tools-and-profile-in-it)).
Unlike the other members it is not recorded in the binding: every read of the shell
document takes it from the handover itself, and only while that handover names the
Launchpad and T3 Code origins the Folder records. Withdrawn, or with a handover that is
missing or refused, the panel is off at the next read. It grants no access and is never
inferred from anything else. Machines writes it only for a pinned Platform at least its
`PLATFORM_ENTRY_CHAT_PANEL_MINIMUM`, the first release that reads it. Absent, the panel
is off.

`buddy` is optional and present only on a personal VM that declares Buddy (root
decision 0210, Machines #811), as its last member. Buddy is a thread of the shared
T3 Code (plan LZD-0033, Machines#1398): `{"generation": 4, "folder": …, "profile":
"buddy", "external_origin": "https://buddy.<login>.lazurio.io"}`, his
folder, which the Platform writes, and the origin of his window where
the lane keeps it; the gateway sends that origin to the shared T3 Code, so he has no
port of his own. The Organization branch of the schema forbids it. The binding records
the folder and profile (`buddyFolder`, `buddyProfile`) and the origin (`buddyOrigin`,
of the Launchpad's own base host, which the binding's parser checks). The shell
document names the origin
([F60](decisions.md#f60--buddys-bubble-in-the-shell-his-origin-in-the-documents-the-protocol-lazuriobuddy-v1-and-lazurio-buddys-launcher-panel-and-full-screen)),
and a pairing asked there is the Chat's, by the same rules
([Chat entry](launchpad-development.md#chat-entry)). Absent, the Osobní Prostředí's own
documents name no Buddy.

On a personal VM the Machine hostname has no Organization label
(`https://launchpad.<login>.lazurio.io`, `https://{module}.<login>.lazurio.io`).
For Lazurio's personal tailnet, decision 0246 specifies
`https://launchpad.<login>.personal.lazurio.io`. For example, take the
[personal VM fixture](../tests/fixtures/machine-context-personal.json) with its
GitHub principal as owner and set `entry` to
[`handoverEntry("example.personal.lazurio.io")`](../tests/fixtures/machine-bindings.ts),
which omits `buddy`. The [schema](../src/machine/lazurio-machine.v1.schema.json)
and [reader](../src/machine/context.ts) accept this handover, and the resulting
[binding](../src/folder/machine-binding.ts) passes validation.

The schema also allows `https://buddy.<login>.personal.lazurio.io` as Buddy's
origin and `lazurio-account` as the personal owner's kind. The reader
[rejects the entire handover](../tests/handover-unread-shapes.test.ts) if either
is present ([#944](https://github.com/Lazurio/LazurioPlatform/issues/944)).

The binding records `entry` alongside the relationships.

| Handover | Binding (`entry.`) | Binding rule |
| --- | --- | --- |
| `launchpad.external_origin` | `externalOrigin` | `https://<hostname>`: lowercase DNS labels, no port, path, query or trailing slash |
| `launchpad.auth_check_url` | `authCheckUrl` | https hostname and a non-empty path, no port or query |
| `launchpad.auth_cookie_name` | `authCookieName` | `[A-Za-z0-9_-]{1,128}` |
| `launchpad.listen_port` | `listenPort` | integer 1024–65535, never 0 |
| `t3code.external_origin` | `t3codeOrigin` | as `externalOrigin` |
| `modules.origin_template` | `moduleOriginTemplate` | `{module}` exactly once, as the whole first label; https, no port, path or query |
| `mausbot.external_origin` | `mausbotOrigin` (optional) | as `externalOrigin` |
| `mausbot.listen_port` | `mausbotListenPort` (optional) | as `listenPort` |
| `mausbot.product` | `mausbotProduct` (optional, only with the two above) | exactly `lazurio-bots` |
| `browser.external_origin` | `browserOrigin` (optional) | as `externalOrigin` |
| `browser.listen_port` | `browserListenPort` (optional) | as `listenPort` |
| `environment_relay.socket` | `environmentRelaySocket` (optional) | `/run/<directory>/<name>.sock`, lowercase letters, digits and `-`, at most 100 characters |
| `sign_out.path` | `signOutPath` (optional) | exactly `/.lazurio/sign-out` |
| `audience` | `audience` (optional) | exactly `public` |
| `chat_panel` | not recorded | exactly `true`; read live for the shell document |
| `buddy.external_origin` | `buddyOrigin` (optional, a personal VM only) | [Only `https://buddy.<slug>.lazurio.io`](../src/shell/contract.ts), with the same base host as the Launchpad |

The relay's socket and the sign-out's path are recorded only when the handover
carries them; neither is rendered into the Folder or part of the Launchpad's public
entry. The audience is recorded only when the handover carries it, is not rendered into
the Folder either, and is part of the Launchpad's public entry, from which the page
learns that the Environment is public. The two MausBot fields, like the two browser fields, are recorded both or neither, and absent (never `null`) when the
handover has no `mausbot`, so an entry recorded from an older handover is unchanged
byte for byte. A present but invalid `mausbot` refuses the whole handover
(`machine-context-invalid`), as every other entry value does. The product decides which
bots the Folder's manual describes (`src/folder/bots.ts`): with it Lazurio Bots, without it
Lazurio MausBot, word for word as before.

The entry's values are kept exactly as written. The [projection](../src/machine/binding.ts)
rejects a handover that violates the binding rules above (`machine-context-invalid`).
A recorded binding with only the four Launchpad values, for example, fails
validation because the entry also requires T3 Code and the module origin template.
`lazurio machine inspect` prints the current handover, `entry` included, after the
same projection.

The entry is declaration, not identity: a re-apply that adds, changes or removes it
keeps the Folder adopted, and `folder-refresh` records it. A changed entry is recorded
even when no rendered text changes (for example only the T3 Code origin), because the
Launchpad acts on the recorded values; an unchanged entry and the same rendered bytes
stay `unchanged`. `manual/this-machine.md` shows the Launchpad origin and loopback port
(through the Organization's gateway on a work VM, through the Machine's own gateway on
a personal VM).

`lazurio launchpad --folder` serves hosted from the recorded `externalOrigin`,
`authCheckUrl`, `authCookieName` and `listenPort` when the entry is present
([hosted entry](hosted-entry.md)); it reads them when it starts, so a changed entry
takes effect at its next start. `moduleOriginTemplate` gives the module links;
`t3codeOrigin` is the Chat entry's link to T3 Code
([Chat entry](launchpad-development.md#chat-entry)), used as recorded; `mausbotOrigin`
is the Lazurio MausBot entry's link and `mausbotListenPort` the loopback port its
pairing code is minted on ([Lazurio MausBot entry](launchpad-development.md#lazurio-mausbot-entry)). The Platform composes
nothing but one substitution: `moduleOrigin` (`src/launchpad/hosted-entry.ts`) fills
the one `{module}` slot with `moduleLabel(id)`, the label the gateway serves the module
at. That rule is the gateway's, not the Platform's, and textually the same as
`moduleLabel` in Machines `workloads/workspace-vm/machine-entry.ts` (the gateway
catalog's `MODULE_ID`, `label()` and `RESERVED`): an id that is not a valid
lazurio.module.v1 id (`^[a-z0-9][a-z0-9-]*$`, at most 128 characters) is refused
(`module-label-invalid`) and never lowercased or rewritten, because the gateway serves
nothing for it; otherwise runs of `-` collapse to one, `-` at both ends is stripped,
the result is cut to 63 characters and a trailing `-` stripped again, so `my--notes`
is served and linked as `my-notes`; an empty label or a name the gateway reserves
(`oauth2`, `api`, `well-known`) is refused. The template states the rule, not that a hostname is served: the gateway's
catalog decides that (it refuses a conflicting port, and two ids with the same label
share one hostname). The Platform never composes a URL from a hostname convention and
reads no environment for it.

One writer, and writing is not switching. Only the Machines role writes the entry.
With Machines #248 (Draft, not released) it writes it to every Machine whose pinned
Platform reads it (Machines' "Entry" gate: the pin is at least the first Platform tag
that projects the entry), Machines whose `lazurio-launchpad.service` is still the
resident Launchpad included. The switch of that unit to the installer-written one
(exactly one listener on the port, observed) is a separate declaration of the
Machines apply ([Launchpad parity](launchpad-parity.md#c2-the-apply-in-order), M2).
The Platform records the entry whenever the handover carries it, switched or not,
because it is declaration, not identity. On a Machine that has not switched, the
resident keeps the Launchpad port, and the recorded entry serves the CLI's module
links and `lazurio doctor`. Until a Machines release writes it, no Folder records an
entry and the Launchpad stays local.

## The Environment's own vault (decision F53)

Root decision 0198 point 1, DEV-6631 contract C2: the handover may carry, on both
branches, the optional and closed top-level member

```json
"vault": {
  "server_url": "https://vaultwarden.<zone>.lazurio.io",
  "account": "vaultwarden-<26 lowercase base32>@<Environment address>",
  "name": "<short Organization> <Environment name> <login>"
}
```

`server_url` is the network's Lazurio Vaultwarden; `account` the Environment's
technical account, which the network generated and pre-allowed for this Environment
alone at its Conglomerate Host's apply (`/admin/invite`), and which until it is
registered is a one-time enrollment capability inside the Environment boundary; `name`
the name of the Environment's own vault: letters, digits and single spaces, at most 50
characters, unique within the network. The Environment registers the account itself,
creates its own organization with it and remembers it by ID; the name only names it
and a change of it renames it ([environment tools](environment-tools.md#the-environments-own-vault-decisions-f43-and-f52)).
Machines writes the member only for a pinned Platform that reads it, as for
`entry.environment_relay`: a Platform vendoring an earlier schema refuses the whole
handover that carries it (`tests/vault-handover.test.ts` shows it). Absent, the
Environment has no vault yet, or, where it was connected the 0197 way, keeps reading
that collection (`src/vault/legacy-0197/`); a personal Environment then keeps its
vault in its user's own Bitwarden, which the user connects in Apps → Vault
(root decision 0203 point 7, [F53's amendment of
2026-10-16](decisions.md#f53-amendment-of-2026-10-16-a-personal-environments-own-bitwarden)). The member is not part of the Machine's
identity and is not recorded in the Folder's binding: the vault reads the live
handover at every operation. Recovery evidence withholds the account, the name and
the vault's host (`<vault-account>`, `<vault-name>`, `<hostname-n>`).

## The home access service (decision F70)

Today's SSH edges between Environments are derived from facts by the home Conglomerate Host's access service (decision 0246) with the source's own key, until the short-lived certificates that decision 0247 describes for GEN4 replace them. Where that service answers is
only ever the handover's to say. Machines writes it on both branches, from the home
host the lane already reads, only while that host switches the service on and its
service would recognize this Machine as a caller, and only for a pinned Platform at
or above its gate (`PLATFORM_HANDOVER_ACCESS_SERVICE_MINIMUM`, unset until a Platform
release with this reader exists):

```json
"access_service": { "origin": "http://example-conglomerate-host.tailnet.example.invalid:8444" }
```

The reader takes exactly `http://`, a tailnet DNS name of at least three labels whose
last label is not numeric (never an address literal) and port 8444; anything else,
or any other member, refuses the handover, and the binding's parser holds a recorded
binding to the same rule. The binding records it as `accessService` after `entry`;
absent stays absent, so a binding without it records the bytes it always did. It is
a declaration, not identity (`machineIdentity` ignores it). `accessServiceOf` answers
it, and the machine commands and the Launchpad of the supervised base then take the
Environment's routes from the service (F70 points 2 to 6); without it, a personal
Machine keeps the assigned peers and nothing calls a service. Every writer of the
routes writes under one lock and only while the live handover still declares what it
acted on (the same origin, or without the member the same assigned peers), so a
late answer of an origin the handover no longer declares, or a refresh of an older
handover's peers, writes nothing; without the member, or with a handover the
Launchpad cannot read (also a missing one, on a base that still has the route
files), only routes whose deadline has passed go, and a refresh without it writes
the binding's own routes (F70's amendment of 2026-11-03, points 5 and 6). A refresh records a
change of only this member, though the Folder renders nothing of it, and recovery
evidence withholds the host's name (`<hostname-n>`).

## Free Environments: the assignment receipt (root decision 0216)

A free Environment is built ahead, nobody's, and assigned to one person later in
Lazurio Auth; the person comes only from that assignment
(Machines `docs/free-environments.md` §5.3 and §5.4,
HumanAndMachine-ai/Machines#955). Its apply never learns who the
person is, so its handover is **auth-sourced**:

```json
"machine": { "id": "personal-env-0007", "kind": "personal-vm", "name": "env-0007", "vmid": 207 },
"owner": { "kind": "assignment", "source": "auth" },
"assignment_receipt": { "path": "/etc/lazurio/assignment.json", "schema_version": "lazurio.assignment.v1" },
"operator": { "os_user": "env-0007", "home": "/home/env-0007", "lazurio_root": "/home/env-0007/Lazurio" },
"entry": { "launchpad": { "external_origin": "https://launchpad.{dns_slug}.lazurio.io", "…": "…" }, "…": "…" }
```

A work Environment's owner is its Organization with `"assignment": { "kind":
"operator", "source": "auth" }`. The machine is the neutral identity, `operator` the
neutral operational account the Machines use, and every name-bound origin of the entry
(`launchpad.external_origin`, `launchpad.auth_check_url`, `t3code`,
`modules.origin_template`, `mausbot`, `browser`, `buddy`) carries `{dns_slug}` as one
whole label. Such a handover never carries `vault` or `services`; the pointer appears
on no other handover.

The person is in the receipt the Environment's assignment finisher writes beside the
handover, under the same root custody: the neutral Machine id, the state and
generation, the first Assigned User (`first`: Lazurio subject and the GitHub id linked
then), the current Assigned User, and, written once at the first binding, the frozen
username `dns_slug`, the person's Linux `account` and its hostname. The Platform
reads it only for an auth-sourced handover and refuses it whole when it is not this
Machine's (its Machine id and, on a work Environment, its Organization) or not the
closed shape. Then `src/machine/assignment.ts` resolves the handover into a context
with the person as the receipt names them: by their **Lazurio account**, never by a
GitHub identity the receipt does not verify. The frozen username `dns_slug` is no
GitHub login: it can be a chosen name, or survive a GitHub rename, relink or unlink
(Machines `docs/free-environments.md` §3 and §5.5).

| Handover | Resolved context |
| --- | --- |
| personal `owner: {kind: assignment}` | `{kind: account, username: <dns_slug>, subject: <first.subject>, github}`: the first Assigned User, for good. `github` is `{login, id}` only when the current generation links the GitHub id the first binding linked (`first.github_id`), with that generation's login (lowercase); otherwise, after a relink to another account or an unlink, `null` |
| personal `machine.name` (neutral) | `<dns_slug>`; `machine.id` stays neutral |
| work `owner.assignment: {kind: operator, source: auth}` | `{kind: operator, account: {username: <dns_slug>, subject: <first.subject>, github}}`: the operator kind, so the Organization presets derive `hosted-organization-personal` as always, and the person by their Lazurio account. `github` is the current generation's linked GitHub account (`{login, id}`, lowercase), or `null`: a work Environment's assignee needs no GitHub account (root decision 0192, Machines `docs/free-environments.md` §3, §5.1) |
| `operator` (operational account) | the receipt's `account`: `/home/<account>`, `/home/<account>/Lazurio` |
| templated origins | filled with `<dns_slug>` |

`machine inspect` prints the handover as written. Every other command acts only once
the receipt names a person: before the first binding it answers `{"kind":"blocked",
"reason":"machine-assignment-pending"}` and creates or refreshes nothing for anybody;
after a release `machine-assignment-released`. For the operational account, or before the binding, the
hosted discovery finds no Folder (`absent`). The person's own user manager runs
`machine folder-init` once both files exist (Machines
`workloads/workspace-vm/person-services.py`): nothing delivered the Folder layout
ahead, so `folder-init` creates the missing `~/Lazurio` (0750), `organizations`
(0755) and, where the preset has one, `personalspace` (0700) in the person's home, as
the Machines role does elsewhere, and then adopts it as usual with the derived preset
(`hosted-personal`, or `hosted-organization-personal` from the operator kind). It
writes nothing before the preset is allowed and what already exists has passed every
rule adoption then holds the layout to (`missingAssignedLayout`): a link at `~/Lazurio`
or at any of its layout directories, dangling or not, a file, another account's or a
shared directory, a Folder adopted from another Machine, a foreign top-level entry, or
a used `personalspace` under a preset that never has one is refused as it is, and
nothing is created, through it or beside it. The
receipt's facts the context takes are written once, except the GitHub account a later
generation links, which a `folder-refresh` records like an assignment: an account
owner is the Machine's identity by its username and subject only, so a link, relink or
unlink never turns the adopted Folder into another Machine's. The binding's digest
stays the handover's.

What people and agents see of such a person, the personal owner or the work
Environment's Assigned User: the Folder's `AGENTS.md` and manual name them as "the user with Lazurio
username `<username>`", followed by "(GitHub login `<login>`, id `<id>`)" or "(no
verified GitHub account)"; the Launchpad's "This Environment" names the username, with
the GitHub account in its details only when verified; the shell's operator (and a work
Environment's Assigned User) is the username, with a GitHub photo only of a verified login;
the personal vault is "Osobní <username>"; the Personalspace's GitHub holder must be
the verified GitHub id, and without one no GitHub account holds or installs a personal
owner's Personalspace (`github-identity-mismatch`); the GitHub sign-in pilot
of a work Environment checks a sign-in against the verified GitHub account and, without
one, offers none (`subject-unknown`); the Auth subject is recorded in the binding and
withheld from recovery evidence (`subject`), never rendered. The Machines write the auth-sourced handover
only for a pinned Platform at or above their `PLATFORM_HANDOVER_ASSIGNMENT_MINIMUM`,
the first release with this reader.

## Delivery by the Machines role (agreed 2026-09-23, Machines #199, v0.12.70)

The Machines resident role installs the Platform from a custody-staged, digest-pinned
binary and never from the network. The owner overlay of both hosted lanes
(workspace-vm and personal-vm) pins `resident_bootstrap.artifacts.platform =
{version, source_commit, target, sha256, size}` copied from the release's
`manifest.json`, and the sibling `resident_bootstrap.artifacts.platform_attestation =
{sha256, size}` for `lazurio.sigstore.json`. The role runs
`<staged>/lazurio install --base ~/.local/share/lazurio` (no `--service`), then
`lazurio machine folder-init` when the Folder is absent, forwarding `resident_bootstrap.folder.locale`
(`cs` | `en`) verbatim as `--locale` when the overlay declares it; absent, no flag is
passed and the preset default applies. The field is accepted only when a Platform
artifact is pinned. The role does not pass `--verify-release`: that is the downloaded
way in of a user's computer and needs Sigstore's trust root from the network
([first installation](update.md#first-installation)); here the pin is the authority,
exactly as before. On an existing installation the same command is the
[offline update](update.md#offline-update): a newer pinned binary is staged,
self-checked and activated by the update contract's own steps
(`{"kind":"updated","from","to",…}`), the same version is `installed` and changes
nothing, and a pin lower than the active version or the high-water mark is refused
(`release-invalid`, `below-floor`) — which the role records as a finding, never
retries with force. Also a **finding, not a failure**: `blocked folder-binding-changed`
on a Folder adopted before the identity-based comparison. The role never runs
`lazurio update`: that is the user's command (below). After writing the handover
on a Machine whose Folder exists (and after `updated`), the role runs
`lazurio machine folder-refresh` (added after v0.1.2; the role needs a pinned release
that has it) so the Folder follows the current handover: exit 0 `refreshed` or
`unchanged` is success, exit 2 `blocked` is a finding to report with its `reason` and
`path`, not a failure to retry, and exit 1 is an operation failure. Nothing of this
changes with F17's addendum of 2026-10-30: `lazurio install` refreshes nothing, and a
user's `lazurio update` that refreshed the Folder first makes the role's refresh
`unchanged` (or `folder-busy` while that refresh holds the lock, retryable as before).

### What the Machines role does with the Lazurio version (F17 addendum 2026-09-28)

The user owns the version of Lazurio on their Machine and updates it with
`lazurio update`; the pin in the owner overlay is a **minimum**
([F17 addendum 2026-09-28](decisions.md#f17--operator-tools-belong-to-the-operator-the-rollout-pins-the-baseline-and-repairs)).
This is the contract for the Machines role; this repository does not change Machines.
Every step below uses only what the product already answers.

| Situation the role reads | What the role does |
| --- | --- |
| No installation (`<base>/bin/lazurio` absent and no `update/high-water`) | Install the pinned release: `<staged>/lazurio install --base <base> --json`, result `installed` |
| Broken installation: the selector `<base>/bin/lazurio` is missing or not a link of its shape, while `update/high-water` survives | Repair with the pinned release when it is at or above the mark (`install` self-checks it and switches); a pin **below** the mark is refused `below-floor` and is a finding: that Machine is repaired only by a release at or above the mark (question Q5 of the distribution shaping) |
| Selector present but dangling, or its executable damaged (`<base>/bin/lazurio --version --json` fails) | Not repaired by `install` of the same version today: it answers `installed` and changes nothing; a lower pin is refused, and only a higher one moves it, as in the next row. A finding for a user; an open gap of the product, not something the role works around |
| Working installation below the pin (`update status --json`: `active` lower than the pinned version) | Raise it: the same `install --base` is the offline update, result `updated` |
| Working installation at or above the pin | Nothing. `install --base` with a lower pin answers `release-invalid` / `below-floor`, which the role records as the fact `ahead`, never a failure, retry or force |
| Any case | Never lower a version; never run `lazurio update` (the user's command) |
| `install` over a supervised installation answers `activation-unhealthy` | A Recovery-mode finding for the readback, never a retry: the new version stays active, nothing was undone, and the repair is forward (a fixed release, or the condition the Launchpad's Recovery mode names) |
| After `installed` or `updated` | Run `lazurio machine folder-refresh` as today (above) |
| PATH entry | Verify, do not create: `install --json` returns `entry`. `state` `created`, `present` or `replaced` is correct; `conflict` or `failed` is a finding with `entry.next` in the readback, and the role never replaces the occupant. A Machine without the entry is repaired by the next `install`, not by a link the role writes itself. The operator account's login shell has `~/.local/bin` on PATH (`workspace_tools` already provides it for npm); `entry.shadowedBy` not `null` is a finding |
| Readback | `lazurio update status --json`: `active`, `highWater`, `lastCheck` and `folderRefresh` (`null`, or `{folder, recorded, product}` while the Folder still needs a refresh) are facts to report; an active version above the pin is not drift |

The role keeps its custody-staged, digest-pinned bytes and its attestation check for
installing and raising. The user's own `lazurio update` verifies inside the product
(F13). The meaning of the overlay fields changes, not their shape.

### What the Machines role must stop expecting (no program rollback, 2026-09-28)

From the first release without rollback (the change of 2026-09-28 in
[product update](update.md); decision [F21](decisions.md#f21--recovery-mode-instead-of-rollback)):

- **No previous version.** After `updated` only the active version is on disk;
  there is no `<base>/previous` link and `update status --json` has no `previous`
  field (it has `legacyRollbackState` until the first `install` or `update` of a
  release without rollback removed what an older release left).
- **No rollback unit.** `lazurio install --service systemd-user` writes
  `lazurio-launchpad.service` (`Restart=always`, `RestartSec=5`, no start rate
  limit, no `OnFailure=`, `PATH` with `~/.local/bin` first) and, on a hosted Machine,
  `lazurio-codex-app-server.service` (below), and removes a
  `lazurio-rollback.service` it wrote earlier. The role does not pass `--service`
  today, so its Machines have none of these units.
- **Never run `lazurio update rollback`.** The command no longer exists (usage
  error, exit 2), and no executable of an earlier version may be copied or
  selected by hand. "Its owner rolled back" is no longer a reason for `ahead`:
  after such a release the active version equals the floor unless the selector is
  damaged, so `ahead` means only that the user updated beyond the pin.
- **The update TO the first release without rollback is still performed by the
  old updater** (the installed `v0.1.x`): it records `previous` and may switch back
  if the new release's Launchpad is unhealthy. The first `install` or `update` the
  new release runs removes that state.

### The Codex app-server unit (F29)

A supervised Launchpad on a hosted Machine has a second installer unit,
`lazurio-codex-app-server.service`, which runs the user's own
`~/.local/bin/codex app-server daemon start` at boot so a Codex client connecting over
SSH (the Codex app, for example) finds the daemon ([product update](update.md#state-on-disk),
[F29](decisions.md#f29--entry-units-of-a-remote-environment-the-launchpad-t3-code-and-the-operators-codex-app-server)).
The Platform converges it itself: the switch's `install --service systemd-user` (C.2
step 6 of [Launchpad parity](launchpad-parity.md#c2-the-apply-in-order)) writes it, and
so does every later `install --base <base> --json` **without** `--service` that raises
the pin, and every `lazurio update` of the user, whenever the base's Launchpad unit
is the installer's unit of that base. So Machines switched before this release get it
from their next apply; the role adds no step and keeps passing `--service` only at the
switch. `serviceInstalled` still says only whether `--service` was given, so the
role's assertion that a pin raise has `serviceInstalled` not `true` holds. "Hosted" is
the handover the role writes: the unit is ensured only when the process is the
declared operator of a readable handover. It never blocks: it is ensured after the
Launchpad unit is in place, and whatever becomes of it — no Codex yet (the unit's
condition skips the start), a unit of that name the installer did not write (left
unchanged), a failing `enable` or `start` — the result is still `installed` or
`updated`, and on a supervised base `codexAppServer` says what happened (`enabled`,
`skipped-not-hosted`, `foreign-unit` with `next`, `failed` with `step` and `next`); an
unsupervised base is left alone and has no such key. The role records `foreign-unit` and `failed` as findings, never
retries with force and never writes, masks, restarts or stops the unit itself: a
restart ends the user's live Codex sessions. Codex stays the user's
([environment tools](environment-tools.md#user-tools-belong-to-the-user-decision-0161-f17));
the role never installs or updates it for this unit. The readback lists both units
(`systemctl --user is-enabled` / `is-active` of each) and reads `lazurio doctor --json`,
where `codex-app-server` is `ok`, `warn` or `skipped` and never `fail`, so it never
stops the C.2 preflight.

## Bounded diagnosis and repair

Inspection reports `machine-context-missing`, `machine-context-invalid`,
`machine-context-custody` or `machine-platform-unsupported`. Initialization also
checks `machine-operator-mismatch`. These failures do not write the handover or
initialize a Folder. Ask the Machines operator to verify managed handover; do not
rewrite identity to impersonate another user.

An interrupted initializer leaves state in place. If its complete journal and
creation receipts are intact, `folder-resume --folder <declared-path>` uses the
existing recovery core to finish forward. The handover journal has its own
version/kind and retained directory identities; precreated work directories are
not mistaken for out-of-order output. It never replaces/moves those directories
and preserves work subsequently added inside them. A missing/replaced directory,
edited output, damaged journal, partial write without a receipt or abandoned lock
requires a user's diagnosis. No automatic cleanup or universal recovery is
promised. Recreating a disposable VM requires separate infrastructure approval.

Product update follows the [product update contract](update.md): the user runs
`lazurio update`; the Machines role installs, repairs and raises to its pin (above).
Folder handover does not change that rule.
The local filesystem boundary assumes no hostile concurrent same-user/root
directory replacement; ownership checks are not a sandbox.

## Qualification boundary

A clean committed checkout can produce a Linux glibc candidate from the Mac:
`bun run scripts/build-candidate.ts /absolute/absent/output --target linux-x64`.
Use `linux-arm64` for the local ARM64 VM. The target and artifact digest in
`identity.json` describe the destination bytes, not the build host. The native
build remains available without `--target`. Cross-compilation is only packaging;
it does not qualify either architecture. See [Bun's executable targets](https://bun.sh/docs/bundler/executables).

Unit fixtures prove parsing/refusal of both handover branches including the
v0.12.61 fields (assignment on the Organization branch only, relationships in the
branch's zone, closed peer shapes) and the 0.12.93 `entry` on both branches (its
projection into the binding, refusal of a port below 1024, an http origin or a
module template whose first label is not the whole `{module}`, a changed entry
recorded by the refresh, and the gateway's label of a module id: normalized,
reserved and empty), the #277 `automation` assignment (a synthetic Automated
Environment handover read as written, its refusals, its projection and round-trip
through the binding, the responsible user withheld from recovery evidence),
preset derivation from the assignment and the narrowing of new choices to it
(`folder-init --preset`, the profile change, the Launchpad offer, the refresh after a
re-assignment, a recorded preset kept valid), that a v0.12.59-shaped
handover still reads, projects and derives exactly as before, the
rendered assignment and relationships, adoption (used work directories, legacy
files, foreign entries, idempotence, the Personalspace conflict), directory
preservation, recognized interruption completion, and the refresh: a personal
handover before and after a work VM peer is added renders that peer as outbound SSH
into the `cs` and `en` `AGENTS.md` and into `manual/this-machine.md` and keeps the
preset and profile; an identical or only-`installed`-rewritten handover is
`unchanged`; an edited or removed owned file is refused by path without a write;
another Machine and a changed derivation are refused; an interrupted refresh
completes through `profile-resume`. A native run of `folder-init`
with the compiled CLI on a fresh Ubuntu 24.04 ARM64 VM against root-issued
v0.12.59-shaped fixture handovers of all three kinds is recorded in
[evidence](evidence/presets-linux-arm64-2026-09-22.md); a native run with a
v0.12.61 handover carrying `owner.assignment` or `relationships` or a 0.12.93
handover carrying `entry`, and a native `folder-refresh`, are not yet recorded.
They do not prove actual
Machines delivery, a real Machines-delivered VM, a native Launchpad preset change,
official release hosting and attestation, native Linux x64 execution,
Organization/module authorization, gateway operation, agent work, VM restart or the
second-VM repeat. Record those separately
at exact source/artifact revisions. The real pilot must exercise the installed
binary and root-issued file under the non-root operator account.
