# Trial adoption into a personal space

Root decision 0261 lets a Marketplace template go into a person's personal
space. `src/launchpad/marketplace.ts` lists, in `personalAdoptionSince`, the
first version of each template that may go there. A version is listed only
after a trial adoption of its release passed with `qualify.ts`:

```bash
git clone https://github.com/LazurioTemplates/<template> /some/scratch/<template>
git -C /some/scratch/<template> checkout <release commit>
bun qualification/personal-adoption/qualify.ts /some/scratch/<template> evidence.json
```

It qualifies exactly one commit: the checkout's `HEAD`, which must be clean
(no change, no untracked file, otherwise it refuses with exit code 2). Every
input (the template's id, its guide, its data template and seed) is read from
that commit's own tree through `git archive`, never from the working
directory. The guide's own commands drive two steps: the personal creation
command (its stack, and `--data` exactly when the template has data) and the
removal of the scaffold's files
after the merge, run as written with the release's commit for `<commit>`. A
guide that states either one only in prose does not qualify: Mission
Control's `7b629799`, whose guide said `git rm -r app/v1`, fails there.

It adopts the release as the template's own `docs/adoption.md` says for the
personal space, through the product's own code. Steps 5, 7 and 8 are only
for a template with data of its own (Mission Control, Deals); a template
without (the design system, a static App) has none of them:

1. `lazurio module create personalspace/<slug> --stack <the guide's stack>`,
   with `--data` exactly when the template has data, as a dry run and then
   the confirmed plan;
2. the Personalspace's slots, committed and merged (with data, the module's
   and its data mount; without, the module's alone);
3. the release merged into the module, every file only the scaffold had
   removed, and the identity the scaffold wrote kept;
4. the App's own steps in its directory, as the profile names them from the
   guide (`bun install --frozen-lockfile`, `bun run check`, `bun run build`;
   the design system builds its tokens first);
5. *with data:* its data repository from the release's `templates/data-repo/`,
   validated and pushed;
6. a start by this account's own user service manager, until healthy, and
   what a person first reads in it;
7. *with data:* one write through the App's HTTP API, landing in `db/` as a
   draft;
8. *with data:* a stop the App's status confirms, then `db/` deleted, and a
   start that clones the data again (Lazurio/LazurioPlatform#1442) and runs
   healthy;
9. a stop the status confirms.

The guide's personal command must name this module (its slug or `<slug>`)
with `--data` when the template has data, and without it when it has none. Its removal block is a third party's code and runs in a
`bwrap` sandbox: no network, IPC, PID or user namespace of the host, a
cleared environment, only `/usr` and `/etc` read-only, no `/run` and no home,
so it reaches no socket of the host (no service manager, no session bus) and
writes only in the module. Before the block runs, a probe in the very same
sandbox must find no service manager, no network and no `/run`, fail to write
outside the module and succeed in it; otherwise the run fails. After the
block, everything is staged (`git add -A`) and the run fails when a file the
release lacks is left (an unstaged one too) or a file of the release is gone,
in the index and on disk alike, whatever the release ignores. A stop counts only by Lazurio's own answer that
the unit's control group is empty (`group-stopped`) or nothing of it is
managed (`not-managed`), with the service manager agreeing that every unit a
start or status named is inactive. Each stop attempt is recorded, its
exception too. Every call names the one app (`--app`). With data, the restoration counts
only when the start cloned the data repository itself: `db/` is gone before
it, and after it `db/` has that repository as its origin, branch `v3` and the
commit pushed, and the draft counts only when `db/` had no change before the
write. Every start attempt counts as possibly live until
such a stop, whatever the start answered. The temporary directory is removed
only once that stop is confirmed; otherwise the run fails and names the
directory for a person. The evidence is written last, with the cleanup's own result, and a
cleanup that fails fails the run.

The trial does not hold the module's coordination across the stop and the
deletion of `db/`: another start of the same unit in that moment, by anyone
else on the account, is not excluded. The trial is run on a station where
nothing else starts that fixture's units.

`QUALIFY_FAULT` provokes one failure path to show how the run reports it:
`stop-incomplete` (the first stop answers `incomplete`), `start-cleanup-required`
(the first start answers `application-cleanup-required`) and `stop-never`
(every stop does, cleanup included). It is the trial's own test seam and
never part of a qualification.

**Nothing here is a person's.** The Folder, the Personalspace and every
GitHub repository live in a temporary directory. GitHub is the test suite's
stand-in (`stubGitHub`) over local bare repositories that git reaches
through `insteadOf`. The holder is the fixture account `privateowner`.
Everything is removed at the end, and the unit is stopped.

It needs Linux with a user service manager, and the network for `bun
install`; it never asks GitHub. It does not cover the gateway of a real
Personal Environment (what `appAccess` is told there), which is checked when
a person first adopts the template.

A template without data of its own (the design system, a static App in
`app/v1`) has no data repository, no write and no restoration: the run checks
that its guide's personal command has no `--data`, builds it by the guide's
own steps and reads its first page.

What differs between templates is its profile in `qualify.ts`:

- the personal slug, which is `planning` for Mission Control and `brand`
  for the design system because `mission-control` and `design-system` are
  reserved (#1436);
- the App's own steps after the merge (the design system builds its tokens
  first) and what a person first reads in it;
- for a template with data, how its data repository starts and the one
  write through its API.

A template without a profile is refused.
