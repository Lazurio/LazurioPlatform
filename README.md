# Lazurio Platform

> **Approved target update, 2026-10-06 (root 0192, since 2026-11-14 decisions 0245, 0246 and 0247):** [Account and Environment access](docs/environment-access.md) refines organizational admission: Lazurio membership and full/app grants, optional GitHub for visitors, Organization Admin approval of the exact Headscale device, and delegated same-Organization sharing. Conflicting older target statements below are superseded; implemented behavior and evidence remain baseline only until a qualified migration. No runtime changes in this documentation update.

Lazurio runs in an **Environment**, a Linux virtual machine on a server. A person's
computer runs [Lazurio App](https://github.com/Lazurio/lazurio-app), never Lazurio itself
([decision 0266](docs/decision-register.md#0266--an-environment-is-a-linux-virtual-machine-a-persons-computer-runs-an-app-never-lazurio)).

[Lazurio's values](https://documentation.lazurio.ai/en/values/) explain the ten
principles that guide our decisions and where today's version still falls short.

**Install Lazurio with one command** in a Linux virtual machine (x64 or arm64):

```sh
curl --proto '=https' --tlsv1.2 -fsSL https://lazurio.ai/install | sh
```

`lazurio.ai/install` serves this once the website route is deployed. Until then, and
until a release carries `install.sh` as an asset, use the script of this repository:

```sh
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/Lazurio/LazurioPlatform/main/install.sh | sh
```

It installs the `lazurio` CLI and the Launchpad (one program) for your user, without
`sudo` and without touching your shell profile, and ends with the next command to run;
afterwards `lazurio update` keeps it current. How the download is checked: the script
compares the executable with the SHA-256 in the release manifest before running it;
the executable then verifies the release's Sigstore attestation itself, with the same
code every later update uses, and refuses to install otherwise; with a signed-in GitHub
CLI the attestation is also checked independently first. The executable's own check
catches a wrong or damaged release but is not proof of the publisher, so the first
installation still rests on HTTPS to lazurio.ai and GitHub, which the script holds on
every redirect; it therefore needs curl (a machine with only wget is told how to
install curl). Details:
[First installation](docs/update.md#first-installation).

**Lazurio Platform** is the public, source-available TypeScript product and codebase.
Its reviewed source produces versioned Lazurio releases; users install those releases
and do not clone the source repository for daily work.

An installed release contains CLI, Launchpad and the **Lazurio Folder Factory**. Folder
Factory is the shared component that plans, generates and reconciles Lazurio-owned paths
in the **Lazurio Folder** from a selected profile: `AGENTS.md`, the agent manual in
`manual/` shipped with the product ([decision F14](docs/decisions.md#f14--agent-manuals-live-in-the-lazurio-folder))
and the `.lazurio/` state. CLI and Launchpad use the same core;
The shared core is the local application boundary, exposed by CLI and Launchpad. The compatible installed
components together with the materialized Lazurio Folder form that Machine's **Lazurio
Environment**. Machines share a versioned environment contract and conventions/interfaces,
not a live shared directory or identical state.

Optional services operated by Human and Machine s.r.o.—Lazurio Account/Auth, Lazurio
Dashboard and managed Machine hosting—are not required for a self-hosted Lazurio
Environment. Their private integration belongs to `HumanAndMachineEmpire`, not this
public codebase.

**Status: release candidates.** `install.sh` downloads a release from GitHub Releases
over HTTPS, and the downloaded `lazurio` verifies that release's attestation before it
installs itself (a signed-in GitHub CLI checks it independently as well); the installed
`lazurio` verifies the attestation of every later update itself,
updates through one activation path, initializes or adopts a Lazurio Folder from the
Machine handover with a workspace preset, re-renders its generated files when Machines
rewrites that handover (`lazurio machine folder-refresh`), and runs the Launchpad.
Existing installations remain on their current implementation until the hosted entry
and content synchronization land.

- [Architecture and ownership](ARCHITECTURE.md)
- [Decisions, alternatives and required amendments](docs/decisions.md)
- [Migration, upgrade and recovery](docs/migration-and-recovery.md)
- [Build and qualification lifecycle](docs/release-cycle.md)
- [Product update contract](docs/update.md)
- [Developer commands and conventions](docs/development.md)
- [Future shared marketplace](docs/marketplace.md)
- [Elastic License 2.0 and output boundaries](docs/licensing.md)
- [Profile evidence and voluntary measurement](docs/profile-evidence.md)
- [Scoped hosted advice and draft execution](docs/hosted-assistance.md)
- [Content synchronization](docs/content-sync.md)
- [Workspace presets](docs/workspace-presets.md)
- [Hosted entry: admission versus identity](docs/hosted-entry.md)
- [Acceptance and implementation slices](docs/acceptance.md)
- [Stack profiles of Modules](docs/stack-profiles.md)
- [A maintainer's Application in production](docs/production-commands.md)
- [Agent contribution contract](AGENTS.md)

The target is people's and agents' work in Environments on servers, including the
Personal Environment with Buddy. A hosted workspace is either private, dedicated to one user, or an
Organization-owned team workspace that several users connect to without personal
credentials; a personal environment is never shared ad hoc. OS/CPU, purpose and
collaboration preferences are separate axes; they do not create product forks.
"Update Lazurio" (product) and "Synchronize content" (Organization repositories) are
separate operations.

This repository is public from its foundation, by explicit instruction. Architecture,
decisions, code, tests and build procedures are openly reviewable. Secrets and private
personal, Organization or customer data never enter Git history, artifacts or logs.
Creating it does not transfer history from `HumanAndMachines/Lazurio`, choose a
license for reused code, redirect distribution or authorize product release.
See [provenance](docs/decisions.md#provenance-and-publication) and
[public development](docs/public-development.md).

New first-party source is available under [Elastic License 2.0](LICENSE)
(`Elastic-2.0`), a source-available license. See [scope and notices](docs/licensing.md).
