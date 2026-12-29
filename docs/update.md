# Product update

Status: **accepted direction of Matěj (2026-09-19, simplified the same
day), implementation in progress.** This document is the single contract for how
an installed Lazurio learns about, obtains and activates a new product version.
It replaces the earlier TUF-based contract and the pilot installer documents
(decision [F13](decisions.md#f13--release-trust-is-github-artifact-attestation)).

**Change of 2026-09-28: no program rollback.** Matěj decided that rollback
is not the safety net ("No back doors for rollback!"); it is decision
[F21](decisions.md#f21--recovery-mode-instead-of-rollback), accepted the same day
(root decision 0166). This contract describes the implementation: there is no
`lazurio update rollback`, no retained previous version and no switch-back. A
candidate proves itself before the switch, the switch is final, and a Launchpad
that cannot start normally serves Recovery mode instead of exiting. The update
**to** the first release without rollback is still performed by the old updater
(see *Migration from releases with rollback*).
The original design predated client deployments. Changes must preserve
compatibility with installed clients.

## Chat distributions

The no-rollback rule above is about the Platform executable. Chat has its own:
the move of an Environment from Lazurio Chat (Alpha) to (Beta) is one-way
([0200](decision-register.md#0200--chat-is-lazurio-t3-code-a-modified-distribution-that-keeps-the-t3-code-brand),
point 4). It is an ordinary update of Chat over the Environment's own data, so
its Chats stay. Only an update whose new version does not start returns by
itself, to the version and the data from before it.
[Alpha's release channel](environment-browser.md#updating-the-forks) belongs to
`Lazurio/t3code`, Beta's to `Lazurio/lazurio-chat`. No Platform update selects
either of them or moves an Environment between them; Machines does, by the
version it pins for that Environment.

- For installation and update, select the distribution first. Check
  its repository, release workflow and signer, tag, package, channel and
  effective mirror, including any managed override. Compare
  versions only within that distribution. Verify the digest and attestation
  and reject substituted or older packages on update. A newer Alpha
  stays on Alpha. Test equal version numbers and reject swapped artifacts or
  signers. A shared version threshold or wildcard signer cannot distinguish them.
- Qualify each consumer separately. Deliver required shell tokens before the
  consuming Chat release (F36). Verify [entry](launchpad-development.md#chat-and-shared-views),
  [one-way links](t3-links.md) and [pairing](native-chat-pairing.md) before
  and after the move. Demonstrate the next update, and an update that does not
  start and returns with work and data intact.
- Keep the installed Lazurio App and its own update channel (0241, 0248).
  The `Lazurio/lazurio-app-v2` installer is no longer the target. The move to
  Beta authorizes no profile import or device key transfer. Keep Alpha
  maintained through the transition. Archiving it requires separate approval
  after the last verified move.

## What Matěj asked for

1. Update is a **conscious step**. Lazurio never activates a new version behind
   the user's back.
2. Availability is shown **continuously**: a Machine that can reach GitHub shows
   the newest release it has verified, and shows how old that knowledge is. It
   cannot show a release that the network withholds from it (see *Knowingly not
   covered*); that case is visible as an ageing last check, not as a version.
3. When the user clicks, the update **dependably happens**: every failure before
   the switch is bounded, leaves the installed product as it was, and the same
   click works again once the outside condition is restored. A crash at any point
   leaves the old or the new version active, never neither. After the switch the
   only direction is forward: a new version whose Launchpad does not come up
   healthy is reported as `activation-unhealthy`, stays active, and is repaired by
   a newer release or by fixing the condition its Recovery mode names. Update state
   damaged from outside the product (`state-invalid`) needs the user's intervention.
4. **Proven practice instead of our own machinery.** Where a maintained standard
   exists (GitHub Releases, Sigstore attestations, systemd, `flock`, an atomic
   symlink) the product uses it and adds nothing beside it.

The model for the user experience and the release flow is T3 Code's updater: a
small explicit state machine, a poller in the long-running app, a pill in the
UI, failures that fall back to `available` with a retry, and a tag-driven CI
release that publishes every platform at once.

## Invariants

- **One core, one command.** CLI and Launchpad run the same `lazurio update`.
  There is no second updater, no worker entrypoint and no installer logic
  outside the product. Since root decision 0212 point 3 the plain command also
  brings the content and the builds up to date before it updates Lazurio itself
  ([One `lazurio update`](#one-lazurio-update-content-tools-builds-and-lazurio-itself)); each
  part keeps its own core, lock and outcome.
- **The user owns the version.** The user of the Environment runs
  `lazurio update`, on a hosted Machine as on their own computer. A provider's pin
  is a minimum: a rollout installs a missing or broken installation and may raise
  one below the pin through the offline update, and never lowers a version
  ([F17 addendum 2026-09-28](decisions.md#f17--operator-tools-belong-to-the-operator-the-rollout-pins-the-baseline-and-repairs)).
- **Explicit activation.** Checking and showing availability are automatic;
  download and activation start only from `lazurio update` or a Launchpad
  action (the pill, or Nová karta's Aktualizovat, which runs the same
  composition); the Launchpad's background work never starts them.
- **No wedge.** Every failure before the switch leaves the installed product as
  it was and the next attempt possible. Downloads are scratch files; there is no
  pending download, no journal and no activation marker.
- **No way back.** The product never returns to an earlier version or state
  after the new one became observable. What stays is atomicity and refusal:
  nothing is left half-written, a candidate proves itself before the selector
  names it, and the switch of `bin/lazurio` is one rename and the commit.
- **Versions only move forward.** The floor is the higher of the active version
  and the durable high-water mark, which records the highest version ever
  activated. No path, `latest`, an exact tag or the offline update, installs a
  version below the floor.
- **Data is repaired forward.** A version never rewrites Folder state into a form
  its predecessor cannot read before it is active; a Folder a newer template
  revision rendered is refused by an older one, never re-rendered older.
- **Running work is never killed to finish an update.** Applications belong to
  the OS service manager ([F8](decisions.md)); only the Launchpad restarts.
- **Self-hosted works alone.** No Human and Machine service takes part in
  checking, downloading, verifying or activating.

## Release and trust

The origin is the public GitHub repository `Lazurio/LazurioPlatform`, compiled
into the binary together with its numeric repository and owner IDs. There are no
Lazurio signing keys, no metadata service and no second origin.

**Publishing.** A protected tag `vX.Y.Z` starts `.github/workflows/release.yml`.
It builds `lazurio-<target>` for every supported target, writes `manifest.json`,
builds the shell artifact `lazurio-shell.tar.gz` (below), creates one Sigstore
bundle with `actions/attest` whose subjects are the manifest, every binary,
`install.sh` and the shell artifact of the tag, attaches everything to a draft
release and publishes it once. `install.sh` and the shell artifact are not in the
manifest, whose targets are executables; a client requires its digests to be among
the subjects, so an added subject changes nothing for it.
Releases are immutable (GitHub immutable releases). Publishing is serialized: the
publishing job runs in one repository-wide concurrency group that queues and
never cancels, in the protected environment `release` with a required reviewer.
Inside that group, immediately before publishing, it lists the published final
releases and refuses a final version that is not greater than every one of them;
the draft is then deleted and nothing is published. Only after that check does it
publish, with `latest` set explicitly for a final version and never for a
prerelease. Before anything is built, a final tag is refused unless its release
candidate passed the qualification journeys and the canary stage
([qualification and the canary](release-cycle.md#qualification-and-the-canary)). Two tags pushed together therefore publish one after the other, and
the lower one fails closed. Every action is pinned by commit. The file name
`release.yml` is permanent: it is the trust entry point of every installed
client.

```json
{
  "schema": 1,
  "version": "1.4.0",
  "source_commit": "<40 hex>",
  "minimum_updater_version": "1.0.0",
  "notes_url": "https://github.com/Lazurio/LazurioPlatform/releases/tag/v1.4.0",
  "targets": { "linux-x64": { "file": "lazurio-linux-x64", "sha256": "<hex>", "size": 0 } }
}
```

`minimum_updater_version` is the oldest installed version able to perform this
update. An older client reports `reinstall-required` and changes nothing. The
value is a constant of the publishing script (`scripts/release-manifest.ts`): the
first release whose updater exists, raised only with an incompatible change of
the update protocol. Ordering is the product order, where a prerelease is below
its final version, so a minimum of `X.Y.Z` would refuse every `X.Y.Z-rc.N`
client.

**The shell artifact.** `lazurio-shell.tar.gz` is the shell of the tag
([F36](decisions.md#f36--the-lazurio-shell-one-library-in-the-platform-served-at-lazurioshelljs-with-lazurioshelljson-the-launchpad-is-its-first-consumer))
for a host outside an Environment, such as the Lazurio Dashboard: it pins the shell
of one release by its tag and the asset's digest instead of loading
`/.lazurio/shell.js` from some Environment. It also carries the Environment
browser's contract, which the forks (T3 Code first, then Lazurio MausBot) vendor
from it by the same tag and digest ([F50](decisions.md#f50--the-environment-browsers-contract-one-module-executable-vectors-and-an-attested-artifact-for-the-forks) point 5).
`scripts/release-shell.ts` builds it once in the publishing job, because nothing in
it depends on a target. The update never downloads it, and an installed Lazurio never
reads it.

| File | Content |
| --- | --- |
| `shell.js` | `/.lazurio/shell.js` byte for byte as every Launchpad of the tag serves it |
| `contract.js` | `src/shell/contract.ts` alone as an ES module without imports (`parseShell`, `parseShellAccount`, `parseShellSignedOut`, `dashboardSlug` and the rest), for a host's server code and tests: importing `shell.js` defines the elements and so needs a DOM |
| `contract.d.ts` | its declarations, which need neither DOM nor Bun types |
| `fonts/*.woff2`, `fonts/LICENSE-*.txt` | the fonts exactly as served at `/.lazurio/fonts/<file>`, where the elements request them, with their licences |
| `browser-contract/pure.js`, `browser-contract/node.js` | the Environment browser's contract module, `src/browser/contract/`, its pure and its Node part, each an ES module of its own: transpiled, not bundled and not minified, with the module's comments; `node.js` imports `./pure.js` and otherwise only `node:` built-ins |
| `browser-contract/pure.d.ts`, `browser-contract/node.d.ts` | their declarations, which need no DOM, Node or Bun types |
| `browser-contract/vectors/README.md`, `browser-contract/vectors/v1/*.json` | the contract's executable vectors and the description of their format, byte for byte |
| `browser-contract/LICENSE` | the module's own licence file, the MIT terms that cover every `browser-contract/` file ([licensing](licensing.md#the-environment-browsers-contract-mit)) |
| `LICENSE`, `NOTICE`, `LICENSE-iconoir.txt` | the Platform's licence (Elastic-2.0, for every file but the contract's) and its notice, which names the MIT exception, and the licence of the interface icons inside `shell.js` |
| `artifact.json` | the listing below |

```json
{
  "schema": "lazurio.shell-artifact.v1",
  "version": "1.4.0",
  "sourceCommit": "<40 hex>",
  "interface": 1,
  "browserContract": {
    "major": 1,
    "files": ["browser-contract/LICENSE", "browser-contract/node.d.ts", "browser-contract/node.js", "…"]
  },
  "files": { "shell.js": "<sha256>", "browser-contract/pure.js": "<sha256>", "…": "<sha256>" }
}
```

`interface` is the version of the elements' promised interface
(`src/shell/interface.ts`). `browserContract` names the contract's major
([F50](decisions.md#f50--the-environment-browsers-contract-one-module-executable-vectors-and-an-attested-artifact-for-the-forks) point 3) and its files, which are exactly the files the
contract's MIT exception covers. `files` names every other file of the archive with
its SHA-256, the contract's included, and the archive holds nothing else. The archive
is deterministic: regular files in path order, mode `0644`, owner and group 0, time
0, and a gzip header without a time or an operating system, so the same source, Bun
and TypeScript give the same bytes.

`browserContract` is an addition to `lazurio.shell-artifact.v1`, not a new version.
Every file the archive held keeps its path and its meaning and stays listed in
`files` with its digest, `interface` stays 1, and nothing is renamed or removed: the
archive gained listed files and one member. A host reads the members it knows, requires `files` to
name exactly the archive's other files, which still holds, and ignores members and
files it does not use; the Dashboard's vendoring does exactly that, and a
`lazurio.shell-artifact.v2` would only make it refuse a release for no change of its
own. The artifact follows the rule of the shell's v1 documents ([F36](decisions.md#f36--the-lazurio-shell-one-library-in-the-platform-served-at-lazurioshelljs-with-lazurioshelljson-the-launchpad-is-its-first-consumer)'s
addendum of 2026-10-05): within v1 it only grows, and a change that would break a
reader is its v2, decided and announced first.

A host verifies the asset of the exact tag it pins, never of `latest`, with the
check `install.sh` runs on an executable:

```sh
gh release download <tag> --repo Lazurio/LazurioPlatform \
  --pattern lazurio-shell.tar.gz --pattern lazurio.sigstore.json
gh attestation verify lazurio-shell.tar.gz --bundle lazurio.sigstore.json \
  --repo Lazurio/LazurioPlatform \
  --signer-workflow Lazurio/LazurioPlatform/.github/workflows/release.yml \
  --source-ref refs/tags/<tag>
```

Only then does it unpack the archive, and it requires that `artifact.json` names the
version of the tag and the commit the attestation names (`sourceRepositoryDigest` of
the certificate in `--format json`, or enforced with `--source-digest <commit>`), and
that the unpacked files are exactly the listed ones with their SHA-256. It records
the tag, the commit and the SHA-256 of the archive as its pin; its vendored copy can
be checked against `artifact.json` at any time. A Sigstore outage may block a bump;
it is never a reason to skip the check. The asset exists only for tags whose
`release.yml` builds it: earlier releases carry none, and an immutable release never
gains one. Likewise only the releases after the browser contract entered the
archive carry `browserContract`.

A fork that vendors the browser contract runs the same check and also requires the
certificate's repository and owner ids (`sourceRepositoryIdentifier` `1361711425`,
`sourceRepositoryOwnerIdentifier` `309688040`), as the Dashboard's vendoring does. It
unpacks only the listed regular files, checks every digest, keeps `browser-contract/`
with its `LICENSE` and the archive's `NOTICE`, and writes a `provenance.json` its CI
checks the vendored bytes against on every run. The commands are in [F50](decisions.md#f50--the-environment-browsers-contract-one-module-executable-vectors-and-an-attested-artifact-for-the-forks)
point 5's addendum of 2026-10-14.

**Check.** The client requests
`https://github.com/<origin>/releases/latest/download/manifest.json`, records the
tag the redirect resolved to, and from then on uses only exact-tag URLs
(`releases/download/<tag>/…`) for the bundle and the artifact. The tag is taken from that first redirect only, which must name
exactly this asset of a `v<version>` tag on the compiled-in origin; anything else is
refused before another request is made. Exact-tag URLs are then followed over HTTPS
wherever GitHub stores the bytes: there is no host allow-list, because the bytes are
authenticated by the attestation and not by where they came from. A manifest whose
version differs from the resolved tag is refused. An update is available when
the verified manifest version is greater than the active version and not lower
than the floor.

**Verify.** With the `sigstore` library (the verifier npm itself uses), against
Sigstore's public trust root, refreshed through Sigstore's own client into a
cache under the install base. All of the following must hold:

- issuer is exactly `https://token.actions.githubusercontent.com`;
- certificate identity matches the anchored, escaped pattern
  `^https://github\.com/<origin>/\.github/workflows/release\.yml@refs/tags/v<version>$`,
  which binds the bytes to the tag;
- the certificate's repository ID and owner ID equal the compiled-in IDs, and its
  source ref and commit equal the tag and the manifest's `source_commit`;
- the attested subjects contain the SHA-256 of the manifest and of the
  downloaded artifact; size and digest of the artifact match the manifest.

A cold trust cache during a Sigstore outage blocks the update; it never weakens
verification.

**Exact version.** `lazurio update --version vX.Y.Z-rc.N` installs one exact tag.
The tag is normalized to a version, the manifest must carry exactly that version,
verification is the same, and the same floor applies: a version below the floor
is refused; a version equal to the high-water mark but not active is allowed,
because an installation rolled back by a release before the change of 2026-09-28
sits below its mark and must be able to return to it. Nothing goes below the
floor. GitHub prereleases are invisible to `latest`, so a release
candidate or a [Ring 0 preview](release-cycle.md#the-ring-0-preview) reaches only the
Machines that ask for it. A release whose manifest has no entry for the installation's
target is refused with `target-unsupported` before an executable is requested. This is the whole canary
mechanism; there are no channels. A Machine that activated a release candidate
follows that line: it takes the next version at or above it, and returning to an
older line is a new installation.

**The command on PATH.** `lazurio install`, first installation and offline update
alike, links the standard entry `~/.local/bin/lazurio` (root decision 0161 point 6)
to the selector `<base>/bin/lazurio` by one atomic rename, and creates
`~/.local/bin` (`0755`) when it is missing. An entry already pointing to the selector
is left alone; a link to the selector of a Lazurio install base (another base, or one that is gone) is replaced; a dangling link of any other shape is someone else's and stays; when `~/.local` or `~/.local/bin` is itself a link or not a directory, nothing is written through it (`conflict`, `parent`); a regular file, a directory or a link to anything else is never
overwritten. The result's `entry` says which (`created`, `present`, `replaced`,
`conflict`, `failed`), whether `~/.local/bin` is on the process PATH, which other
`lazurio` resolves first on it (`shadowedBy`, changed in no way) and, in `next`, what
the user or an agent should do. `path`, the directory to put on PATH, is
`~/.local/bin` when the link exists and `<base>/bin` otherwise. The installation
never fails because of its entry, and shell profiles are never edited.

**First installation** is the one step the installed product cannot authenticate
for itself; what it proves is spelled out in [First installation](#first-installation).

**Knowingly not covered.** An attacker who controls both the network and a valid
TLS certificate for `github.com` can hold a client on its current version; they
cannot downgrade it or make it run foreign bytes. The last verified check time in
`update status` is how that freeze becomes visible. The trust base is named in
full: the governance of this repository is the authorization policy (whoever can
run the protected release workflow on a protected tag can publish); GitHub
Actions OIDC, which asserts the workflow identity, and Sigstore's certificate
authority, transparency log and trust root, which the verifier relies on, are
cryptographic dependencies outside Lazurio's control. A private fork is a different product configuration with its
own compiled-in origin and IDs, not a runtime setting.

## First installation

Decision [F20](decisions.md#f20--one-command-first-installation-the-downloaded-executable-verifies-its-own-release).
On a new computer Lazurio is installed by one command, and from then on it updates
itself with `lazurio update`:

```sh
curl --proto '=https' --tlsv1.2 -fsSL https://lazurio.ai/install | sh
```

Until the website route is deployed, and until a release carries `install.sh` as an
asset, the script is served from this repository:
`https://raw.githubusercontent.com/Lazurio/LazurioPlatform/main/install.sh`.
Arguments after `sh -s --` go to `lazurio install` (`--service systemd-user
--folder <absolute Folder>` installs the supervised Launchpad); `LAZURIO_VERSION=vX.Y.Z`
installs one exact tag, which must be a release that already carries this mechanism
(an older executable does not know `--verify-release` and refuses the call). Only Linux
on x64 and arm64 is supported
([0266](decision-register.md#0266--an-environment-is-a-linux-virtual-machine-a-persons-computer-runs-an-app-never-lazurio));
anywhere else the script says so in one sentence and installs nothing. It needs only
`curl` and `sha256sum`, runs as the user who will use Lazurio (root is refused),
never uses `sudo` and never edits a shell profile. The script installs the latest
release, so it works from the first release built with `--verify-release` on; until
that release is published an older executable refuses the call and nothing is
installed.

**curl only, deliberately.** Every download of the script follows GitHub's redirects
into its asset storage, and every hop must stay HTTPS: `curl --proto '=https'
--proto-redir '=https'` refuses a downgrade (`curl: (1) Protocol "http" disabled (in
redirect)`), the download fails and nothing is executed. That matters because the
script compares the executable with a manifest that arrives the same way: a plaintext
hop could supply a forged manifest and a matching executable, which the comparison
would pass, and the executable's own check runs only after it has started. `wget`
cannot be held to that portably: GNU wget 1.x has no option that restricts the scheme
of a redirect (`--https-only` applies only to recursive retrieval), wget2 and BusyBox
wget differ again in options and in how they print response headers, and BusyBox
wget has no `--max-redirect` at all. Following redirects by hand
(`--max-redirect=0`, reading `Location`) would have to be right for all three
families without a way to prove it here, so there is no `wget` fallback: a smaller
script that is certainly safe beats a wider one that is probably safe. The cost,
plainly: most Linux systems ship curl, but some ship only wget
(some Ubuntu Desktop releases, for example); there the script names the package to install
(`sudo apt install curl`, `sudo dnf install curl`) and stops before any request. The
one command itself is a `curl` command, so such a computer needs curl first anyway.

**Two ways in, kept apart in code and here.**

- **Downloaded** (a user's computer): `install.sh` runs
  `<executable> install --verify-release <directory>`. Before anything is written, the
  executable holds itself against the release it says it is, through
  `verifyReleaseDocuments`, the same function `lazurio update` runs on a release it
  fetched: the manifest must carry the executable's own version and source commit,
  its target entry must have the size and SHA-256 of the running file, and the bundle
  must be the release workflow's attestation at that tag with the manifest and that
  digest among its subjects. Any refusal happens before the first write and leaves
  nothing behind; the staged copy is then held against the digest that was verified.
- **Staged** (the Machines role, [offline update](#offline-update)): `<staged>/lazurio
  install --base <base>` from a custody-staged, digest-pinned file. No release files,
  no network, no verification by the executable: the custody that pinned the bytes is
  the authority. This path is unchanged.

**What `install.sh` does, in order.** Resolve the platform; resolve the tag from
GitHub's first redirect of `latest`, which is not followed and must be the exact-tag
HTTPS URL of this repository (an `http://` answer is refused before another request);
download the manifest, the executable and
`lazurio.sigstore.json` by exact tag into a private temporary directory (`0700`);
hold the executable against the manifest's SHA-256 **before it is executed**; when a
signed-in `gh` is present, run `gh attestation verify` on the manifest and the
executable, also before anything is executed; then run the executable as above. The
temporary directory is removed whatever happens.

**The trust chain, honestly.**

| Step | Protects against | Does not protect against |
| --- | --- | --- |
| HTTPS to `lazurio.ai` for the route | a network attacker without a valid `lazurio.ai` certificate | whoever controls `lazurio.ai` or its hosting: they choose the script |
| HTTPS to `github.com` for the script (behind the redirect) and the release files | a network attacker without a valid GitHub certificate | GitHub itself; whoever can publish a release (the repository governance of [F13](decisions.md#f13--release-trust-is-github-artifact-attestation)) |
| SHA-256 of the executable against the manifest, checked by the script before execution | a corrupted or truncated download, the executable of another target or release | a manifest and executable swapped together: they come from the same place |
| The attestation, checked by the downloaded executable | a release not built by `release.yml` at its tag (an asset uploaded by hand, a manifest, bundle and executable that do not belong together, a stale or wrong mirror), as long as the executable is genuine | a malicious executable: it can skip the check and print "Verified" |
| `gh attestation verify`, when a signed-in `gh` is present | everything the attestation proves, by a verifier that did not arrive with the download | nothing beyond what the attestation itself proves |

A check performed by the downloaded executable protects against a swapped download
only to the extent that the script and the executable come from different places or
the script pins what it expects. Behind a redirect both come from the same GitHub
release, and the script pins nothing that release does not already say, so the first
installation stays trust on first use through HTTPS, with the attestation checked
independently wherever a verifier exists that did not come in the download. What the
executable's own check adds is that an honest executable never installs itself out of
a release that is not what the release workflow published, and that the first
installation takes the same verification path as every update. After it, every
update is authenticated by the installed product before a byte of the new version
runs.

**Trust root: offline and online.** Checking a bundle is offline: certificate chain to
Sigstore's Fulcio root, signed certificate timestamp, transparency-log inclusion,
DSSE signature and the identity policy are all verified from the bundle against
Sigstore's trusted root. That trusted root itself comes online, from Sigstore's TUF
repository (`tuf-repo-cdn.sigstore.dev`), bootstrapped from the TUF root compiled into
the executable (`@sigstore/tuf`). A first installation has no cache, so it needs that
network: without it the result is `trust-unavailable` and nothing is installed. The
cache it uses is fresh, inside the private download directory, and removed with it;
no cache found lying around is ever taken as the starting root. `lazurio update`
keeps its own cache under the install base (`sigstore/`). The staged way in needs
none of this.

**What a user reads.** Success, on a new Linux laptop:

```text
Installing Lazurio v1.4.0 for linux-x64.
Checked: lazurio-linux-x64 matches the SHA-256 in the manifest of v1.4.0.
The GitHub CLI (gh) is not installed, so there is no independent second check; lazurio verifies the release attestation itself next.
Verified: this executable is lazurio 1.4.0 for linux-x64, built and attested by the release workflow of Lazurio/LazurioPlatform at v1.4.0.
Lazurio 1.4.0 is installed.
The command is /home/ana/.local/bin/lazurio.
/home/ana/.local/bin is on your PATH.
Next, create your Lazurio Folder and start the Launchpad:
  lazurio folder-init --folder /home/ana/Lazurio --access local --locale en --detail concise
  lazurio launchpad --folder /home/ana/Lazurio
The Folder's language and style are your choice: --locale cs and --detail technical are the alternatives.
```

With a signed-in `gh` the third line is `Checked by the GitHub CLI: attested by the
release workflow of Lazurio/LazurioPlatform at v1.4.0.`; with a `gh` that is not
signed in it says so and continues. The first step depends on `~/Lazurio`: absent,
`folder-init` and the Launchpad as above; an initialized Folder, only the Launchpad;
anything else there is left alone and `folder-init` is offered for a path that does
not exist yet. With `--service` the service runs the Launchpad and no first step is
printed. When `~/.local/bin` is not on PATH, or another `lazurio` comes first, the
commands name this installation by its full path, the result says `Put
~/.local/bin on your PATH` or names the other program, and the pointer to the agent
prompt below follows.

Refusals, on stderr, exit 1, each saying what happened to the computer:

| Situation | Message |
| --- | --- |
| Unsupported platform | `install.sh: Lazurio supports only Linux on x64 and arm64. This computer is <uname -s> <uname -m>; nothing was installed.` |
| Run as root | `install.sh: Lazurio installs for one user and never needs sudo. Run this again as the user who will use Lazurio, without sudo.` |
| No curl (also when only `wget` is present) | `install.sh: Lazurio needs curl to download itself over HTTPS, and curl is not installed. Install it with your system's package manager (for example: sudo apt install curl on Ubuntu or Debian, sudo dnf install curl on Fedora), then run this again.` |
| A redirect leaves HTTPS | curl's own line (`curl: (1) Protocol "http" disabled (in redirect)`), then `install.sh: could not download <asset> of <tag> from GitHub; nothing was installed.` |
| No digest tool | `install.sh: Lazurio needs sha256sum to check the download, and it is not installed. Install it and run this again.` |
| GitHub unreachable | `install.sh: cannot reach https://github.com/Lazurio/LazurioPlatform; nothing was installed.` |
| `latest` redirects elsewhere | `install.sh: the latest release did not redirect to a release of Lazurio/LazurioPlatform; nothing was installed.` |
| No usable tag | `install.sh: could not find out which release is the latest one; nothing was installed.` |
| A file missing | `install.sh: could not download <asset> of <tag> from GitHub; nothing was installed.` |
| Manifest of another version | `install.sh: the manifest of <tag> names another version; nothing was installed.` |
| No executable for the platform | `install.sh: release <tag> has no executable for <target>; nothing was installed.` |
| Digest mismatch | `install.sh: the downloaded lazurio-<target> does not match the SHA-256 in the manifest of <tag>, so it was not run; nothing was installed.` |
| `gh` refuses | `install.sh: gh attestation verify refused <asset> of <tag>, so nothing was run; nothing was installed.` |
| The executable refuses | its own lines, then `install.sh: lazurio did not install itself; the reason is above.` |

The executable's own refusals of the downloaded way in keep the stable code first,
then say it in words:

- `Installation failed: attestation-invalid` — `The release attestation does not
  vouch for this executable: it is not what the release workflow of
  Lazurio/LazurioPlatform built for this version. Nothing was installed.`
- `Installation failed: trust-unavailable` — `Sigstore's trust root could not be
  reached, so the release attestation could not be checked. Nothing was installed.
  Try again when this computer can reach tuf-repo-cdn.sigstore.dev.`
- `Installation failed: release-invalid` — `The release files do not describe this
  executable (<manifest|bundle|artifact>: <reason>). Nothing was installed.`

**One standard installation.** Lazurio is installed exactly the standard way on every
Environment: the install base, its selector `<base>/bin/lazurio`, the link
`~/.local/bin/lazurio` to it, and `~/.local/bin` on PATH with no other `lazurio` before
it. A deviation is reported, never silently overwritten and never kept as a supported
variant. `lazurio install` reports what it found (*The command on PATH* above) and,
when the installation deviates, prints the command that produces the prepared agent
prompt: `lazurio install prompt [--locale cs|en] [--json]`. It reads the installation
without writing and names the standard layout on this platform, what was found
instead (`not-installed`, `entry-missing`, `entry-stale`, `entry-foreign`,
`entry-parent`, `entry-unreadable`, `directory-not-on-path`, `shadowed`), what the
agent may do by itself (read the state, run `lazurio install`, which is convergent,
install with the official installer), what only on the user's explicit
instruction (move aside something that is not Lazurio's at the entry, edit a shell
profile, remove the legacy root CLI link or another shadowing `lazurio`), and how
success is proven (`command -v lazurio` names the entry, `lazurio --version`,
`lazurio update status`, and `install prompt --json` reporting `"standard": true`).
Deviations are relative to the PATH of the process that asks, so an agent asks from a
new login shell of the user.

### Serving `https://lazurio.ai/install`

The website lives in another repository; this is its contract.

- **Redirect, recommended.** `GET` and `HEAD` of `https://lazurio.ai/install` answer
  `302 Found` (or `307`) with `Location:
  https://github.com/Lazurio/LazurioPlatform/releases/latest/download/install.sh`
  and `Cache-Control: no-store` on the redirect itself. `curl -fsSL` follows it; the
  website holds no copy that can drift, and every new release is served the moment it
  is published.
- **Proxy, only if a redirect is impossible.** The response body is byte-identical to
  the `install.sh` asset of the current latest release: no templating, minification,
  line-ending change, injected analytics or query variants; `Content-Type:
  text/x-shellscript; charset=utf-8` (or `text/plain; charset=utf-8`); no
  `Content-Encoding` unless the client asked for one; `Cache-Control: public,
  max-age=300` at most, so a new release takes over within minutes. Checkable at any
  time: the SHA-256 of `curl --proto '=https' --tlsv1.2 -fsSL https://lazurio.ai/install` equals that of the
  release asset, and `gh attestation verify install.sh --bundle lazurio.sigstore.json
  --repo Lazurio/LazurioPlatform` accepts it, because `install.sh` is an attested
  subject.
- **HTTPS only.** Plain `http://lazurio.ai/install` redirects to the HTTPS route and
  serves nothing else.
- **Order.** `releases/latest/download/install.sh` exists only from the first release
  built by a workflow that attaches it; the route goes live after that release.
  `release.yml` attaches `install.sh` of the tag and makes it an attested subject;
  releases up to v0.1.7 were built before that and carry no such asset.

## State on disk

Everything lives under the per-user install base
(`${XDG_DATA_HOME:-~/.local/share}/lazurio`). Unknown entries are tolerated.

| Path | Meaning |
| --- | --- |
| `versions/<version>/lazurio` | immutable installed versions; only the active one is kept, the rest are pruned after an activation |
| `bin/lazurio` → `../versions/<v>/lazurio` | the only selector of the active version |
| `update/lock` | one kernel `flock` for every mutating update operation |
| `update/high-water` | highest version ever activated; only ever raised |
| `update/launchpad.sock` | the supervised Launchpad's health socket |
| `update/last-check.json` | cache of the last check for the pill and the CLI notice; disposable |
| `sigstore/` | Sigstore's trust-root cache; disposable |
| `content/content-<Folder digest>.lock` | the per-Folder lock of content installation ([content sync](content-sync.md#one-operation-at-a-time-and-its-leftovers)) |
| `organization-settings/<Folder digest>.json` | the Folder's record of its Organization's settings: the version applied last, when, each item's outcome and the last error ([F45](decisions.md#f45--organization-settings-reach-the-environment-asked-through-its-relay-recorded-in-the-folder-reported-back)); owner-only bookkeeping, since what applies is what the Folder records |

Releases up to `v0.1.x` also wrote `previous` and `update/pending.json`; the
migration removes them (*Migration from releases with rollback*). A running
Launchpad of a pruned version keeps its unlinked executable (POSIX).

`high-water` is written as a temporary file made durable,
renamed over the target, with the directory made durable. A crash leaves the old
or the new content, never a partial one. Status is computed from these paths when asked; there is no observed-state file
and no configuration file. A supervised installation is one whose systemd user
unit `lazurio-launchpad.service` was written by `lazurio install` (its first line
is the installer's marker); the Folder path lives in that unit. A unit of that
name written by anyone else — a Machines resident runtime, a user — makes the
installation unsupervised: nothing is restarted and that unit is never
rewritten. The unit is this installation's only with the marker AND this base's
exact `ExecStart=` line; a marked unit of another install base is that
installation's, so this one is unsupervised and `install --service` refuses it as
`foreign-unit` before anything changes.

The unit `lazurio install --service systemd-user` writes:

```ini
# Written by `lazurio install`; rewritten by it, so edit a drop-in instead.
[Unit]
Description=Lazurio Launchpad
StartLimitIntervalSec=0

[Service]
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=<base>/bin/lazurio launchpad --base <base> --folder <Folder>
Restart=always
RestartSec=5

[Install]
WantedBy=default.target

[X-Lazurio]
Folder=<Folder>
```

The Launchpad must always run. It restarts after every exit, five seconds apart,
and never ends `failed`: `systemd.unit(5)` counts manual starts toward
`StartLimitIntervalSec=`/`StartLimitBurst=` and stops automatic restarts once the
limit is hit, so the limit is switched off (`0`, pinned in `[Unit]` against a
manager-wide default). There is no `OnFailure=`. `PATH` puts the user's
standard tool path `~/.local/bin` first ([environment tools](environment-tools.md#the-standard-path-decision-0161-point-6)),
so the Launchpad and what it starts find Bun and the other tools there.

**The Codex app-server unit ([F29](decisions.md#f29--entry-units-of-a-remote-environment-the-launchpad-t3-code-and-the-operators-codex-app-server)).**
The Platform converges its entry units itself. Whenever `lazurio install` (with or
without `--service`) or `lazurio update` (online, or offline through `install --base`)
finds this base supervised — its Launchpad unit is this base's — in a Remote
Environment — the process is the declared operator of the Machine handover
(`discoverHostedOperator` answers `hosted`) — it ensures a second unit, so a Codex
client connecting over SSH (the Codex app, for example) finds the user's Codex
app-server daemon after every boot without anyone starting it by hand:

```ini
# Written by `lazurio install`; rewritten by it, so edit a drop-in instead.
[Unit]
Description=Codex app-server daemon (operator's Codex)
ConditionFileIsExecutable=%h/.local/bin/codex

[Service]
Type=oneshot
RemainAfterExit=yes
KillMode=process
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=%h/.local/bin/codex app-server daemon start
ExecStop=-%h/.local/bin/codex app-server daemon stop
TimeoutStartSec=60

[Install]
WantedBy=default.target
```

It runs the user's own Codex from its standard entry: `daemon start` detaches the
daemon and exits, and the unit stays `active` for what it started. Codex — binary,
version, updater, configuration, sign-in — stays the user's (root decision 0161):
the Platform never installs, updates or reconfigures it. Without Codex the condition
skips the start and nothing fails. `KillMode=process` leaves the daemon's processes to
Codex's own `daemon stop`; there is no `Restart=` (Codex supervises its daemon), no
`PrivateTmp=` (the daemon's socket lives under `/tmp`, where a client session of the
same account must find it) and no ordering against the Launchpad unit. The unit names
no base and no Folder, so every installation renders the same bytes and the marker
alone says it is the installer's; an unmarked file of that name (or a masked unit) is
someone else's and is never rewritten, enabled or started.

The step runs only after the Launchpad unit is in place (on `update`, after a
successful run, outside the lock): the unit is written when its text differs (then
`daemon-reload`), enabled and started; `install` and `update` never `restart` or
`stop` it, because that would end live Codex sessions, and `start` of an active unit
changes nothing. Nothing about it ever fails the installation, the update or the
Launchpad switch: `kind`, `serviceInstalled` (still only whether `--service` was
given) and success mean what they meant. On a supervised base the result of
`install` and of `update` (`updated` or `up-to-date`) carries `codexAppServer` —
`{"state":"enabled"}`, `{"state":"skipped-not-hosted"}` (a workstation, or a hosted
context that cannot be read, which `lazurio doctor` names), `{"state":"foreign-unit",
"next"}` or `{"state":"failed","step":"unit"|"reload"|"enable"|"start","next"}`; a
base without its Launchpad unit is left alone and its result has no such key. The
first online update **to** the release that brings this runs the previous release's
updater and converges nothing; the next `install --base` or update does.
`lazurio doctor` reports the daemon as the fact `codex-app-server` (`ok`, `warn` or
`skipped`, never `fail`; [doctor](launchpad-development.md#doctor)); `lazurio recover` and
Recovery mode do not look at it.

**The Environment browser's units ([F38](decisions.md#f38--the-environment-browser-of-a-remote-environment-one-chromium-a-window-per-thread-a-view-behind-the-gateway)).**
On the same supervised hosted base, and only when the Machine handover's `entry`
carries `browser` (Machines writes it for a guest whose gateway roster routes
`browser.`), `install` and `update` ensure three more units the same way, after the
Codex unit:

- `lazurio-display.service`: `Xvfb :1 -screen 0 1920x1080x24 -nolisten tcp`, the
  Environment's virtual screen, with a start that waits for the screen's socket;
  `ConditionFileIsExecutable=/usr/bin/Xvfb` (Machines' package).
- `lazurio-browser.service`: the newest Chrome for Testing agent-browser installed
  under `~/.agent-browser/browsers/` (the path Machines' AppArmor profile admits),
  `exec`'d by `/bin/sh` so Chrome is the unit's main process, headed on `DISPLAY=:1`,
  profile `~/.local/share/lazurio-browser/profile`, DevTools on loopback port 9222,
  `--deny-permission-prompts`, WebMCP
  (`--enable-features=WebMCP,WebMCPTesting,DevToolsWebMCPSupport`: pages register
  tools that agents list and call with `agent-browser webmcp`; Chrome 157 renamed
  the page's part from `WebMCPTesting` to `WebMCP`) and the Lazurio extension
  (`--load-extension=~/.local/share/lazurio-browser/extension`, [F39](decisions.md#f39--the-peoples-view-of-the-environment-browser-one-tab-of-a-person-is-one-remote-tab)
  point 7) with `LAZURIO_BROWSER_EXTENSION=<its digest>` in the unit's environment;
  `BindsTo=`/`After=` the display, `Restart=always`, and `RestartPreventExitStatus=78`
  for "no Chrome to run". The browser's own memory budget
  ([F38 addenda 2026-10-10 and 2026-10-20](decisions.md#f38--the-environment-browser-of-a-remote-environment-one-chromium-a-window-per-thread-a-view-behind-the-gateway)):
  `MemoryMax=30%` as the floor, raised before each start by an optional
  `ExecStartPre=-/bin/sh -c '…'` to the Environment's `MemTotal` minus 4 GiB where
  that is more (`systemctl --user set-property --runtime %n MemoryMax=<bytes>`, held
  in the user manager's runtime directory until the guest restarts, never in the unit
  file), `MemorySwapMax=20%`, `OOMPolicy=continue` and `OOMScoreAdjust=250`.
  Chrome asks the user manager for a scope of its own, which this budget does not
  reach, so the drop-in `app-org.chromium.Chromium-.scope.d/50-lazurio.conf` beside the
  units (`RefuseManualStart=yes`) makes the manager refuse it
  ([F38 addendum 2026-12-29](decisions.md#f38--the-environment-browser-of-a-remote-environment-one-chromium-a-window-per-thread-a-view-behind-the-gateway)).
  A changed drop-in brings a `daemon-reload` and no restart; it holds from the
  browser's next start.
  Before each start, `ExecStartPre=-/bin/rm -rf` removes the profile's
  `Default/Sessions`, so a restarted browser opens none of the old tabs.
  Where the unit's first line names the ordinary Chrome of Google's Ubuntu package,
  `install` and `update` keep that build
  ([which Chrome it is](environment-browser.md#which-chrome-it-is)). That unit runs
  `/opt/google/chrome/chrome` over the same profile and has an `ExecStop` that waits until
  Chrome has written everything. The extension is packed into
  `~/.local/share/lazurio-browser/extension-package` instead, where a policy that Machines
  writes finds it, and the second drop-in, `app-com.google.Chrome-.scope.d/50-lazurio.conf`,
  is the one for that build's scope. Only `lazurio browser build` changes the build.
- `lazurio-browser-view.service`: the users' view (F39), this base's `<selector>
  browser serve --port <entry.browser.listen_port> --origin
  <entry.browser.external_origin>`, a long-running service with `Restart=always`.

The screen's and the browser's texts name no base, Folder or address; the view's names
this base's selector and the entry's port and origin. `install` and `update` first
write the extension's files that differ next to the profile, never into it. Each unit
is written when its text differs (then one `daemon-reload`), and all three are enabled
and started. `install` and `update` never stop or restart the screen. They restart the
browser only when its own text changed: a new flag or a new extension, whose digest is
in the text. That restart closes every window; agents open theirs again, and the
profile keeps its sign-ins (F39 point 10). They restart the view when its own text
changed; after an update, the supervised Launchpad also restarts its own view when that
still runs another installation ([F47](decisions.md#f47--nová-karta-one-shell-element-for-every-apps-right-panel-the-places-that-hold-a-remote-tab-and-the-environments-overview),
"The view after an update"). The result carries
`environmentBrowser`: `{"state":"enabled"}`, `{"state":"skipped-not-hosted"}`,
`{"state":"skipped-not-declared"}` (no `entry.browser`; nothing is written or stopped),
`{"state":"foreign-unit","unit","next"}` or `{"state":"failed","step","next"}`; never a
reason to fail. The step `lock` means that `lazurio browser build` is changing the
browser's build: after 30 s of waiting, nothing is written or started, because that
command does both itself. The same run removes a copy of the profile that such a change
left more than 7 days ago. The hosted context is asked once for both convergences. `lazurio
doctor` reports it as `environment-browser`.

**Computer Use ([F59](decisions.md#f59--computer-use-on-a-remote-environment-the-cua-drivers-daemon-on-the-screen-one-mcp-server-computer-for-every-agent)).** On the same supervised hosted base, with the same
`entry.browser` (the screen), `install` and `update` then ensure one more unit the same
way, `lazurio-computer.service`:

- `ExecStart=%h/.local/bin/cua-driver serve --no-overlay --permission-mode standard
  --socket %h/.local/state/lazurio-computer/driver.sock`: the Cua Driver's daemon,
  standalone (no `--embedded`, whose liveness pipe would end it at once under systemd),
  without its cursor overlay, in the driver's default agent-authorization mode.
- `DISPLAY=:1`, `XDG_SESSION_TYPE=x11`, `DBUS_SESSION_BUS_ADDRESS=unix:path=%t/bus` (the
  user manager's session bus, where the AT-SPI bus is activated),
  `CUA_DRIVER_RS_TELEMETRY_ENABLED=0` and `CUA_DRIVER_RS_UPDATE_CHECK=0`.
- `BindsTo=`/`After=` the display; `ConditionFileIsExecutable=%h/.local/bin/cua-driver`,
  so without Machines' driver the unit is skipped, never failed; `Restart=on-failure`.

It is written when its text differs (then one `daemon-reload`), enabled, restarted
only when its own text changed, and started; the screen and the browser are not touched
again. Then, where the driver is there, each installed harness gets the MCP server
`computer` (`<home>/.local/bin/cua-driver mcp --socket
<home>/.local/state/lazurio-computer/driver.sock` with the same two settings) through
its own CLI, exactly as Executor's entry; where it is not, Lazurio's own entry is removed
(`codex mcp remove computer`, `claude mcp remove --scope user computer`). Another entry,
and one named `computer` that is not Lazurio's, are never changed. The result carries
`computerUse`: `{"state":"enabled","agents"}`, `{"state":"driver-missing","agents","next"}`,
`{"state":"skipped-not-hosted"}`, `{"state":"skipped-not-declared"}`,
`{"state":"foreign-unit","next"}` or `{"state":"failed","step","next"}`; never a reason to
fail. `lazurio doctor` reports it as `computer-use`.

**Executor ([F44](decisions.md#f44--executor-in-every-remote-environment-installed-run-and-connected-to-the-agents-by-lazurio), addendum of 2026-10-11).**
On the same supervised hosted base, `install` and `update` then read Executor's state
as `lazurio executor status` does, and never set it up: a first setup downloads about
100 MB and may take minutes, and a Machines apply gives its install step a bounded
time (#298). The Launchpad of that base sets Executor up in the background after it
starts, as `lazurio executor setup` does: the pinned version from verified npm
tarballs into `~/.local/share/executor-cli/<version>/`, the wrapper
`~/.local/bin/executor`, its service `sh.executor.daemon.service` on `127.0.0.1:4789`
with Lazurio's drop-in, and the MCP server `executor` in Codex and Claude Code, each
only what is missing. It starts one setup per start, and only where Executor is
`not-installed`, `outdated`, `not-running` or `incomplete`; Settings → Tools →
executor shows how it goes. So the first online update **to** a release that brings
Executor sets it up too: the update restarts the Launchpad, and the new one does it.
The result carries `executor`: `{"state":"running"}`, `{"state":"skipped-not-hosted"}`,
or the state read (`not-installed`, `outdated`, `conflict`, `not-running`,
`incomplete`, `unsupported` with its `reason`, or `failed` when it cannot be read)
with `next`; never a reason to fail, and a base without its Launchpad unit is left
alone. `lazurio doctor` reports it as `executor` (`ok`, `warn` or `skipped`, never
`fail`).

## Offline update

A Machine delivered by Machines receives the Platform from a custody-staged,
digest-pinned binary, never from the network ([machine handover](machine-handover.md),
"Delivery by the Machines role"); the pin is a minimum, and after that the user
updates with `lazurio update`. The same command that installs it also moves an
existing installation forward: `<staged>/lazurio install --base <base>` run from an
executable **newer** than the active version is the offline update. It takes the
update contract's own steps with the bytes coming from the staged file instead of a
release: what a release with rollback left is migrated, the executable is copied into
`versions/<version>/` and held against its digest, its `self-check` (with the
Launchpad probe when the installation is supervised) must pass (a failure removes
what was placed and switches nothing), the selector is switched by rename and the
high-water mark is raised; a supervised Launchpad that does not report the new
version is `activation-unhealthy`, exactly as for `lazurio update`. The supervisor is
the installer-written unit if there is one; with a foreign unit or none nothing is
restarted and `restartRequired` is true. The result is `{"kind":"updated","from",
"to","restartRequired","path","serviceInstalled"}` (with `--service` also
`codexAppServer`, above). The same version again is
`installed` and changes nothing; a version lower than the active one or below the
high-water mark is refused as `release-invalid` (`reason: "below-floor"`), so a stale
pin can never downgrade a Machine and there is no force. The mark is the floor even
when the selector is missing or damaged: a tree with `update/high-water` at `1.1.0`
and no readable `bin/lazurio` refuses a staged `1.0.0` and is repaired by `1.1.0` or
newer, which proves itself by its `self-check` and becomes active with the mark
unchanged; the whole update state is read and validated first, so a leftover marker
without a selector is `state-invalid` and nothing is staged or switched. Trust is the custody that
staged the binary (its attestation is verified there with `gh attestation verify`);
the running product verifies nothing about a file it was asked to run. This is the
staged way in of [First installation](#first-installation): `--verify-release` is the
downloaded way in and is neither needed nor used here.

## Activation

`lazurio update` under the lock:

1. Migrate what a release with rollback left (below). Check, download into
   scratch, verify, place into `versions/<version>/`, all on the same filesystem.
2. **Refuse before changing anything.** Run the new binary's `self-check`: it
   reports the expected identity and can read the current install base and
   Folder state. On a supervised installation the updater also passes
   `--launchpad`: the candidate runs the Launchpad start sequence against the
   real base and the unit's Folder **read-only** (no Folder lock, no real port, no
   health socket under the base), serves its bundled page on a private temporary
   socket, answers its own health once and exits. A failure removes the candidate
   and ends here with `self-check-failed` (a refused probe names its condition:
   `reason: "launchpad-refused"`, `refusal: <check>`); nothing was switched.
   A Folder state the candidate cannot read is named the same way:
   `reason: "folder-state"` with the enumerated `condition` (for example
   `unknown-output`, an output that version does not render), the state `file`,
   the `field` only when it is one of the product's own field or output names,
   an unknown output's fixed `area` (`agents-skills`, `claude-skills`, `manual`,
   `top-level`, `other`), the template revision the Folder records (`recorded`),
   the candidate's (`product`) and `newer` when the Folder was rendered by a
   newer template. A key read from the Folder is never carried, whatever its
   form: it is the Folder's content. Every value is one the product defines,
   inside Recovery's tier-1 rules. `self-check` prints it as
   `{"folderStateRefused": …}` and says it on stderr; `lazurio update` adds it to
   its `Update failed` line, and Doctor and Recovery mode carry it as the
   context of `folder-state-unreadable` (#782).
3. **Switch** `bin/lazurio` by one rename and make the directory durable: the
   commit. Then raise the high-water mark; a crash in between leaves the mark
   below the active version, which the floor already covers.
4. Prune every version except the active one.
5. **Unsupervised (no service):** done; a running Launchpad reports that a
   restart finishes the update (`restartRequired`).
   **Supervised:** restart `lazurio-launchpad.service` and poll its health socket
   until it reports the new version, for at most 30 seconds. Healthy: `updated`.
   Anything else: `activation-unhealthy` (`{from, to}`), exit status 1. **Nothing
   is switched back.** The new version stays active; its Launchpad is in
   Recovery mode (below) or not running, and the unit keeps restarting it.
6. **Refresh the Folder** ([F17's addendum of 2026-10-30](decisions.md#f17--operator-tools-belong-to-the-operator-the-rollout-pins-the-baseline-and-repairs)),
   still under the lock, when the Folder records an older template revision than the
   new version renders: that version's own refresh, through the selector
   ([below](#the-folders-refresh)). Whatever it answers, the outcome above stands.

What the probe cannot catch lands in Recovery mode: a conflict on the real port,
a difference between the updater's and the unit's environment, a crash after
minutes of use.

The Launchpad action starts the same command as
`systemd-run --user --unit lazurio-update … update --version <v>`, so it outlives
the Launchpad restart it causes. The pill follows that unit and
`last-check.json`. A crash of the updater after the switch and before the
restart leaves the new version active and the old Launchpad running; the pill
says that a restart of the Launchpad finishes the update.

`state-invalid` never clears, rewrites or guesses: the product keeps running what
the selector names, the high-water mark is untouched, mutating update commands
refuse with the offending path, and `update status` shows it. It is reachable only
by interference from outside the product and is resolved by a user. An
unreadable `high-water` is `state-invalid` as well; a missing one means the floor
is the active version.

### Recovery mode

When the Launchpad cannot start normally because of a condition the executable
can name, it does not exit (check `start-refused`). The conditions and their
stable ids: `folder-state-unreadable` (the Folder or its state cannot be read by
this version: not owned, unknown entries, unknown key or schema),
`folder-transaction-pending` (an interrupted profile or tools change),
`folder-lock-unavailable`, `hosted-entry-invalid`, `asset-missing` (the page this
executable carries does not serve completely). A Folder that is busy for a moment
(lock held, transaction in flight) is retried for a few seconds first.

In Recovery mode the Launchpad keeps the port it would have served on (the hosted
entry's port behind the same admission, when the Folder's recorded entry still reads
and is valid, which a pending transaction, a held lock or an unknown key elsewhere in
the state do not prevent; otherwise an ephemeral loopback port that no gateway proxies
to) and answers every page path with `503` and the Recovery page, which shows the
reason, the result of `lazurio recover` with the prompt for a repair agent to copy
and the prepared issue, and files nothing ([recovery](recovery.md#the-recovery-page));
when the page does not serve completely, with a plain-text body naming the check and
the reason. `GET /api/recovery` returns what `lazurio recover --json` prints for this
Folder; every other `/api/…` route answers `503 {error: "recovery-mode", check,
reason}`, and the health socket `503 {mode: "recovery", check, reason}`. An updater of
any release reads that as not healthy. `lazurio launchpad` prints
`{url, scope: "recovery-mode", check, reason}`; locally the URL carries the fragment
token the evidence needs. It changes nothing; after the condition is repaired, a
restart of the Launchpad starts it normally. An executable that cannot run at all is
restarted by the unit every five seconds and picks up a fixed release on the next
restart.

### Migration from releases with rollback

Releases up to `v0.1.x` kept `previous`, wrote `update/pending.json` around a
supervised activation and, with `install --service`, wrote
`lazurio-rollback.service` and `OnFailure=` into the Launchpad unit. The migration
`src/update/migrations/remove-rollback/` (its README names the entry points and
the condition for deleting it) runs under the lock at the start of `lazurio
update` and `lazurio install`, after validating the whole update state:

| Found | Outcome |
| --- | --- |
| marker, selector on `from` | marker deleted |
| marker, selector on `to`, `previous` on `from` | mark raised to `to`, marker deleted; nothing is switched back. When its Launchpad is not healthy and nothing newer is available, `lazurio update` answers `activation-unhealthy` (`stage: "legacy-marker"`) |
| marker in any other combination, or unreadable | `state-invalid`, untouched |
| installer-written `lazurio-rollback.service` | deleted |
| installer-written Launchpad unit of this base with `OnFailure=` | rewritten to the unit above; `daemon-reload`, no restart |
| `previous` | deleted; every version but the active one pruned |

`update status` reports `legacyRollbackState: true` until the migration ran.

**The update to the first release without rollback is still performed by the old
updater.** It writes `previous` and a marker, and it switches back if the new
release's Launchpad is not healthy within its deadline; a leftover rollback unit
can still run the old `previous` binary. That is the last rollback that can
happen; it cannot be prevented without blocking the update, and it happens only
if the new release is unhealthy, which its Recovery mode (`503` on the health
socket) makes the correct decision. From the first mutating command the new
release runs, the migration removes all of it.

## One `lazurio update`: content, tools, builds and Lazurio itself

Root decision 0212 point 3 (Matěj, 2026-10-24; [F9's second amendment of
2026-10-24](decisions.md#second-amendment-of-2026-10-24-one-lazurio-update-composes-content-builds-and-lazurio-itself)).
`lazurio update` has the same meaning on a computer and on an Environment: it brings
everything the user owns up to date. Agents run it before every task; Nová karta's
Aktualizovat button runs it by hand. One composition (`updateEverything` in
`src/update/everything.ts`) runs these parts, in this order:

1. **Content.** The clean primary checkouts of the Organizations the Environment holds go
   to their published branch: the same core, lock and record as the Launchpad's hourly
   round and `lazurio organization sync` ([content synchronization](content-sync.md#synchronization--implemented-2026-10-24)).
   When another content operation holds the Folder's lock (the hourly round, an
   installation) it asks again every 2 seconds for up to 2 minutes, then answers
   `content-busy`.
2. **Tools**: the Bun each app pins (`packageManager: bun@x.y.z`, decision F62, root
   decision 0171 addendum of 2026-10-24; plan DEV-6682), before any build, so a build
   never waits for it. The pins are those of every app the module checkouts the content
   part fast-forwarded in this run declare, read from the commits it brought, each pin
   once (`runtimePins` in the module core). Each is made available with the resolver a
   start uses (`prewarmModuleRuntimes` with the module core's `resolveBun`): the user's
   Bun when it is that version, the runtime cache, or a verified fetch into it. One pin
   at a time:
   - a pin there already, the user's own Bun included, is `cached`, and nothing is
     fetched; a fetched one is `fetched`;
   - **offline**: the first `runtime-unavailable` (the registry did not answer) ends the
     fetches for the run. That pin is `refused` with that reason. Every pin after it is
     only looked up without the network: `cached` when the user's Bun or the cache has it,
     otherwise `not-fetched` with the same reason, never tried. That one answer about the
     network, and no other refusal, holds for the builds of the same run (below), in
     memory and never for the next run;
   - every other refusal is `refused` with the reason a start would give
     (`runtime-version-unknown`, `runtime-disk-full`, `runtime-unsupported-platform`,
     `operation-failed`), and the pre-warm goes on. `runtime-integrity-failed`, a
     download that did not verify or a program that reports another version, is also
     `warning: true`: it was discarded, never used;
   - the pre-warm never fails the update: its items are findings, and the exit status
     stays the product's. A pin that cannot be read (a moved app's package.json missing,
     unreadable or pinning something other than an exact Bun, or a moved module the
     catalog does not declare) makes the part one `failed` item, after the pins that were
     read are pre-warmed; only a package that pins nothing adds nothing.

   When nothing moved, nothing is read. Apps whose checkout this run did not move are not
   pre-warmed, even those with a build state whose pin is not cached: a pin changes only
   with a commit, and this run's commits are those the content brought; the build of any
   other app resolves its own pin first through the same resolver (F62 point 6), and an
   app whose build is current needs no Bun of its own until it starts its own server.
   Pre-warming every opened app's pin would fetch about 70 MB per version nothing in this
   run asked for.
3. **Builds.** Every built app with a build state (someone opened it once) whose checkout
   moved past its build is built in the foreground and swapped in where it runs (decision
   F58's refresh, `refreshBuilt` in the module core). A commit whose last build failed is
   not built again here (an explicit `lazurio module build` does that), unless what failed
   may pass by itself: its pinned Bun could not be fetched (`runtime-unavailable`,
   `runtime-disk-full`, F62 point 7). An app nobody opened gets no first build: its first
   Open builds it. After the tools part found the registry not answering, a build whose
   pinned Bun is neither the user's nor in the cache refuses at once with
   `runtime-unavailable` (a local lookup, no second attempt at the registry) and the next
   run builds it; a person's start, Open or build outside the run still asks the
   registry. Where the Launchpad runs its apps in its own session
   (no user service manager), that Launchpad owns their dependency trees until it ends, so the CLI leaves
   their builds to it: its build watcher builds and swaps what the content brought within
   seconds, or at its next start, and finds the Bun the CLI's tools part fetched in the
   runtime cache they share (a build that starts while that fetch is under way waits for
   it under the version's exclusion, F62 point 3).
4. **Lazurio itself**, as the rest of this document describes, last.

**Why this order.** Content, tools and builds change nothing that runs until a build swaps
(a fetched Bun is a new directory of the runtime cache), and a swap refuses no connection
(F58); the product's activation restarts the Launchpad. Run
last, a restart never interrupts the other parts, and in the Launchpad the job has done
everything else before it goes down with the restart. A new Lazurio that would build
differently does so at its own first sweep. The decision lists the parts with Lazurio
first; the order is the Platform's choice for these reasons.

**Isolation.** A part that fails, or cannot run here, is one item of the answer and never
stops the next: content is synchronized when the release cannot be verified, and Lazurio
is updated when GitHub refuses a repository.

**The answer.** With `--json`, the product's own answer as before (`updated`,
`up-to-date` or `error`, with every key this document names) gains `items`, one per
repository, pinned Bun, built app and the product, in the order the parts gave them:

```json
{"kind":"up-to-date","running":"0.1.12","latest":"0.1.12","folderRefresh":null,
 "items":[
  {"part":"content","organization":"Alpha","root":"organizations/alpha","path":".","kind":"root","branch":"main","repository":"Alpha/alpha_GEN4","result":"current","at":"…"},
  {"part":"content","organization":"Alpha","root":"organizations/alpha","path":"workspace/site","kind":"module","branch":"main","repository":"Alpha/site","result":"fast-forwarded","from":"…","to":"…","at":"…"},
  {"part":"content","organization":"Alpha","root":"organizations/alpha","path":"mission-control/db","kind":"data","branch":"v3","repository":"Alpha/mission-control-data","parent":"mission-control","result":"current","to":"…","at":"…"},
  {"part":"content","organization":"Alpha","root":"organizations/alpha","path":"workspace/Beta_GEN3/notes","kind":"module","branch":"main","repository":"Beta/notes","home":"Beta","module":"notes","result":"current","to":"…","at":"…"},
  {"part":"tools","packageManager":"bun@1.4.3","result":"fetched"},
  {"part":"build","organization":"alpha","module":"site","app":"app/package.json","result":"built","commit":"…"},
  {"part":"product","result":"current","version":"0.1.12"}]}
```

A content item is a repository's answer of the synchronization (`fast-forwarded`,
`current`, `blocked` with its reason, `absent`, `denied`, `unavailable`, `failed`), or the
part as a whole. Its `kind` is the kind of repository: `root`, `module` (a Module's
checkout, a shared Module's too) or `data` (a Module's data repository). Where it belongs
comes with it, from the slots alone, so that a reader shows it as the Module Standard's
[kinds of repository](module-standard.md#kinds-of-repository-in-an-organization) say
without guessing from its path ([F67's addendum of
2026-11-21](decisions.md#addendum-of-2026-11-21-shared-module-and-how-the-kinds-of-repository-are-shown)):
every item names its repository as declared in `repository`, `<owner>/<name>` (a
module's or data repository's slot remote, the root's `root_repository.locator`; absent
only where the root's declaration could not be read), a `data` item names its Module's path relative to the root in `parent`, and a shared
Module's item and its data's name its home Organization in `home` (the slot's
`home_organization`) and the shared Module's slot slug in `module` (its `slug`, else the
last segment of its path; the synchronization reads no manifest for it, and Nová karta's
update view names its row as Apps names its tile, from the catalog: F67's addendum of
2026-11-22). The fields are additive: an
item of the Organization's own Module has neither `home` nor `module`, and a reader that
does not know them reads the item as before. Nová karta's update view shows a row's
repositories as its name's tooltip, never as its name. Each step of a repository under way carries
the same fields. The part as a whole: `{"part":"content","result":"not-run","reason"}` with `folder-unreadable`,
`not-for-this-environment`, `content-busy` or `not-installed`. A tools item is a pinned
Bun by its pin (`packageManager`): `cached`, `fetched`, `refused` with its reason (and
`warning: true` for `runtime-integrity-failed`) or `not-fetched` with
`runtime-unavailable`. A
build item is `built`, `current` or `failed` with the build's own reason; what runs stays
as it was. The product item is `current`, `updated` (`from`, `to`), `started` (the
Launchpad's run, below), `failed` with its code, or `not-run`. A part that threw is
`{"part","result":"failed","reason":"operation-failed"}`. Without `--json` the lines of a
repository that moved or is left as it is, a summary of the content, a line per pinned
Bun fetched or not (a warning first for one that did not verify; nothing for one that was
there already), a line per app built or not built, then the product's own lines as before. The exit status is the product's,
as before: a blocked checkout, a pinned Bun that could not be had or a failed build is a
finding in its item, never a failed command. Content, tools and builds need the Folder (`--folder`, the supervised unit's, or in a
Remote Environment the declared operator's); without one only Lazurio is updated and its
answer is exactly as before, without `items`. `lazurio update --version <tag>` and `--check` name Lazurio only,
as does the Launchpad's pill.

**In the Launchpad.** `POST /api/update/everything` with `{}` starts the same composition
as a job of the installed Launchpad, behind the admission of every `/api/*` route (the
local token, or the gateway's session and the same origin for a write), and answers `202
{kind: "update-everything", job, joined}`; while a run is under way it answers that run
with `joined: true`, so a second click joins it. `GET /api/update/everything` answers the
newest run, `{kind, job: {id, state: "running" | "succeeded", lines} | null}`, where each
line is an item's step while under way (`checking`, `fetching` and `fast-forwarding` with
the commit it moves to, a pin's `fetching` while its Bun is made available, `building`
with its commit, Lazurio's `checking`) and then its answer. Its content part is the
Launchpad's own synchronization, its tools part pre-warms with the Launchpad's own
resolver, whose fetches its builds share, its builds are swapped in by the Launchpad at
once, and Lazurio is updated through the pill's own action, which
starts `lazurio update --version` in the unit that outlives the restart it causes
(`result: "started"`), and which refreshes the Folder after the switch. When the check
finds nothing newer (`result: "current"`), the Launchpad runs the Folder's refresh as
`lazurio update` would ([below](#the-folders-refresh)); nothing of it is a line of the
run. The job lives in the Launchpad's memory and ends with it; what the
run did stays in its owners' records (the content's record, the builds' states, the
selector). A Launchpad that is not an installed one answers `503 update-unavailable`; a
public Environment, whose visitors do not own it, `404`. Nová karta's Aktualizovat is its
button, wherever Nová karta is, standalone too: Codex Desktop's side browser opens it at
`https://launchpad.<Environment's host>/new-tab` ([F47's addendum of
2026-10-24](decisions.md#f47--nová-karta-one-shell-element-for-every-apps-right-panel-the-places-that-hold-a-remote-tab-and-the-environments-overview)).

**In the background, never Lazurio itself.** The Launchpad's own content and builds every
hour and at the Open of one module ([content synchronization](content-sync.md#when-it-runs))
never check, download or activate a product version: that stays this explicit command.
The pipeline owns the minimum version (a pin is a minimum, F17's addendum of 2026-09-28);
`lazurio update` takes Lazurio above it (root decision 0212 point 5).

## Surfaces

- **Launchpad.** Poller: first check shortly after start, then every few minutes
  with jitter. Pill states `idle`, `checking`, `available`, `downloading`,
  `activating`, and failures that return to `available` with the error and a
  retry. It shows version, a link to the release notes and the single action
  appropriate to the state. The Launchpad serves it on its loopback session as
  `GET /api/update/status` (computed from disk and the unit, never the network)
  and `POST /api/update/apply` with the version the pill showed. The page asks
  the status every ten seconds while it is shown, and at once when it is shown
  again; a page in the background asks nothing (plan DEV-6656). A version the
  last check no longer names is refused and the pill re-checks. A last verified
  check older than 24 hours is shown prominently by its age whenever the pill
  is shown; it changes no state. `state-invalid` is shown with its path and offers no action. The page
  shows the pill only while an update is available or under way, after a failed
  update and with `state-invalid`; "up to date" and a running check show nothing
  (Matěj 2026-09-28, as in T3 Code). Apps shows the pill as one card in one place
  (Lazurio/LazurioPlatform#1530): at the foot of the left column while the column
  stands beside the page, otherwise (a narrow viewport, a hidden column) at the top
  of the page, never both. It has four states a person reads: available (the
  version, the running one, the release notes, Later and Update), updating
  (starting, downloading and verifying, activating, or the restart that finishes
  it; no action), done and failed (the error's code, selectable, Retry where the
  pill offers it, and Close). Done is shown only when the running Lazurio is the
  version this browser asked for, after the restart, never on the click. Later
  turns the offer of that version into a quiet line at the column's foot for a
  day, and Close does the same for a failure; then the card speaks again, and a
  newer version speaks at once. A failed check is only a quiet line with its code,
  since nothing was updated. The status says where its error comes from
  (`errorSource`: `update` or `check`); `reinstall-required`, which a check finds,
  is shown as a failure without Retry. What the browser remembers (Later, Close,
  the update it started) stays in this browser on this Environment's origin;
  without storage the card is shown in full and done is never claimed.
  In Lazurio Chat the same card is the section "Lazurio" of Settings → Environment
  (`apps/web/src/screens/settings/LazurioVersion.tsx`), by the same rules, words and
  memory. There it also says what the card keeps silent: the running version, whether it is
  the newest and when that was last checked. While the update restarts the Launchpad, its
  silence is not said to be a failure for two minutes, neither there nor in the rows around.
  Chat's left panel announces the version and leads there (`updateTo` of the shell's document,
  [F36](decisions.md#f36-addendum-of-2026-12-29-chats-panel-announces-a-newer-lazurio)).
  A run in flight is "downloading" only while
  the version it fetches is newer than the Launchpad. That version is read from the
  run's unit, which systemd-run describes by its command line
  (`… update --version v<version> …`), or kept by the child that runs it. While
  downloading, the pill names that version, not a newer release learned meanwhile.
  After the restart, while the run finishes what follows the switch (the Folder's
  refresh, the units), nothing is downloading and nothing is offered to start, even
  when a newer release is already known. A run whose version is unknown counts as
  downloading while a newer release is known. Nothing about the Folder's refresh is ever shown
  ([below](#the-folders-refresh)).
- **CLI.** `lazurio update` (everything, [above](#one-lazurio-update-content-tools-builds-and-lazurio-itself)), `--check`, `--version <tag>`, `update status
  [--json]`, `--folder <Folder>` on `update` and `update status`,
  `lazurio install [--verify-release <directory>] [--service
  systemd-user]` (from a newer executable over an existing installation: the offline
  update), `lazurio install prompt`, `lazurio --version`. `lazurio launchpad --folder <Folder>` serves behind the
  Organization's gateway when the Folder records a hosted entry
  ([hosted entry](hosted-entry.md)); the pill and `POST /api/update/apply` pass the
  gateway's admission like every other request there. Other commands print a one-line notice from
  `last-check.json` and never touch the network for it.
  After a real change of version `lazurio update` prints the new release's notes
  (`notesUrl` in `--json`, from the verified manifest) and tells the agent to read
  them, with those of any release skipped, and to tell the user what changed for them
  and what to check: once an agent has updated, the pill with that link is gone. The
  version that ran the update prints the line, so a release's own change to it is seen
  only from the next update on.
- <a id="the-folders-refresh"></a>**The Folder's refresh** ([F17's addendum of
  2026-10-30](decisions.md#f17--operator-tools-belong-to-the-operator-the-rollout-pins-the-baseline-and-repairs)).
  When the Folder records an older template revision than the active version renders,
  `lazurio update` refreshes it itself, after the switch and also when it finds nothing
  newer. The refresh is the active version's own command, run through the selector as a
  bounded child (two minutes), so it is the one Folder change path
  ([F14](decisions.md#f14--agent-manuals-live-in-the-lazurio-folder)) with its lock,
  transaction and refusals, never a second writer:
  - `lazurio machine folder-refresh` for the declared operator's Folder on a hosted
    Machine;
  - `lazurio profile-update` with the recorded choices at the current revision for
    every other Folder.

  The two minutes bound a child that waits or hangs outside the Folder's
  transaction; a child that is inside it when they run out (`.lazurio/transaction`
  exists) is given another two minutes, as often as that holds, and never killed
  there, because killing it leaves a prepared transaction that blocks the Folder and
  the Launchpad (Lazurio/LazurioPlatform#1205). A prepared transaction that an earlier,
  interrupted change left (its `prepared.json` marker present) is finished first, by
  the active version's explicit recovery `lazurio profile-resume --folder <Folder>
  --target-revision <the marker's nextRevision>`, which validates the whole journal and
  the active files under the lock and refuses, changing nothing, when they do not
  agree; on the hosted operator's Folder a restart of its Launchpad, which refused to
  start on the pending transaction, is then owed and done by the refresh that follows.
  A refusal is the outcome `failed` with the reason `transaction-pending`, and the
  transaction stays for an explicit repair. An incomplete preparation without a marker
  is not resumed here.

  The Folder is `--folder`, the supervised unit's, or on a hosted Machine the declared
  operator's from the handover; none known, nothing is refreshed. The updater learns the
  revision of a new version from its `self-check` report (`templateRevision`); a version
  that does not state it refreshes nothing, never a guess. `folder-busy` and
  `stale-revision` are retried (six attempts, a second apart), each after reading the
  Folder again. A refresh that is blocked or fails never fails, reverts or delays the
  update: the result carries the outcome as `folderRefresh {state: "refreshed" |
  "unchanged" | "blocked" | "failed", reason?, path?}`, or `null` when none was needed,
  and the exit status stays the product's. `reason` is only a product code, and `path`
  only a path within the Folder: relative, without an empty, `.` or `..` segment or a
  drive or UNC prefix, at most 512 characters, and with no control or invisible
  formatting character, so nothing reaches a terminal as an escape. Anything else the
  child printed is dropped. The text names the refusal and what to do
  about it. The Launchpad's update of everything, when its check finds nothing newer,
  runs the same refresh under the update lock (and leaves it to an update that holds
  the lock). The Launchpad never shows a refresh, needed or blocked.
  `lazurio update status` (`folderRefresh {folder, recorded, product}`) and `lazurio
  doctor` (`folder-refresh`, `warn folder-refresh-needed`) keep reporting a Folder that
  still needs one, for agents; reading only, no lock, no write. A hosted Folder's
  top-level entry it does not own no longer blocks the refresh (decision F10's addendum
  of 2026-11-03); `lazurio update` and `update status` report such entries as
  `folderForeignEntries {folder, entries}` with one line: the reader's own work moves to
  `~/Documents/<task>/`, anyone else's stays and the user hears about it. `lazurio
  doctor` reports them as `folder-top-level`, `warn foreign-entries`. A name not shown as
  itself is reported without its text; a top level that cannot be listed is
  `folderForeignEntries {folder, unreadable: true}` and `warn top-level-unreadable`, never
  clean.
- **Exit status.** `0` success or up to date, `10` update available (`--check`),
  `2` usage, `1` failure or busy. `--json` carries one stable error code from a
  short list (`network-unavailable`, `release-invalid`, `attestation-invalid`,
  `trust-unavailable`, `target-unsupported`, `reinstall-required`, `busy`,
  `storage-unavailable`, `disk-full`, `not-installed`, `self-check-failed`,
  `activation-failed` (the service manager refused to start the unit),
  `activation-unhealthy`, `state-invalid`, `internal`). `rollback-unavailable`
  is retired and never reused.
- **Identity in the binary.** Version, commit, target, origin and its numeric IDs
  are embedded at build time.

## Never silently stale

1. Local: the pill and the CLI notice, fed by the poller.
2. Observed: `lazurio update status --json` is what an outside observer reads:
   running, active and latest known version and the time of the last verified
   check. Today that observer is the Machines readback on hosted Machines, which
   observes the version and does not own it; later
   it is the managed service once a Machine is enrolled through Lazurio Account.
   An unused installation that nobody observes gets an OS-scheduled check only
   when a real consumer needs it.

Lazurio Account login, a Dashboard-selected Machine profile and internal
analytics stay additive consumers as described in
[F10](decisions.md) and [F11](decisions.md): typed, revisioned requests in, status
out. Login never becomes local authority and analytics can never block an update.

## Deliberately narrow

`linux-x64` and `linux-arm64` are supported (`linux-arm64` was first
built for the qualification VM; the one-command installation offers it as well,
F20). Installation is per-user. Supervision exists only as a systemd
user service. There is no other operating system, no automatic activation, no channel, no
resumable download, no delta update, no OS-scheduled check, no watchdog and no
rollback.

## Evidence required before any Machine depends on this

- Behavioural tests against a local fixture origin: forward update, refusal of
  a version below the floor through `latest` and through an exact tag, the
  equal-high-water return, a candidate refused by its Launchpad probe with the
  base unchanged byte for byte, `activation-unhealthy` with nothing undone, every
  row of the migration table, tag/manifest mismatch, wrong identity, wrong
  repository ID, tampered artifact and manifest, raced `latest`, cold trust cache
  offline, disk full, concurrent runs, kill at every activation step, and
  Recovery mode for every named start refusal.
- One real release candidate published by `release.yml` and verified by a
  compiled client, because a fixture cannot prove the GitHub and Sigstore path.
- Native qualification on Linux with systemd: A → B, a B refused at start that
  ends `activation-unhealthy` while the unit restarts without ever reaching
  `failed`, a candidate refused before the switch by its probe, a real reboot, no
  way back. Then the same journey on a canary Environment.

## Removed by this contract

The pilot installer (`src/distribution`, `product install|recover|status|activate`)
with its journal and replay; TUF roles, keys, floors and the publisher; the
metadata tree on GitHub Pages and its refresh job; channel documents; the signed
identity document; the activation worker, the readiness file and the stability
period; `activation.json`, `previous.json`, `observed.json`, `config.json`; the
documents `pilot-repair.md` and `expired-trust-recovery.md`.
