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
command (its stack and `--data`) and the removal of the scaffold's files
after the merge, run as written with the release's commit for `<commit>`. A
guide that states either one only in prose does not qualify: Mission
Control's `7b629799`, whose guide said `git rm -r app/v1`, fails there.

It adopts the release as the template's own `docs/adoption.md` says for the
personal space, through the product's own code:

1. `lazurio module create personalspace/<slug> --stack vite-react --data`,
   as a dry run and then the confirmed plan;
2. the Personalspace's slots, committed and merged;
3. the release merged into the module, every file only the scaffold had
   removed, and the identity the scaffold wrote kept;
4. `bun install --frozen-lockfile`, `bun run check` and `bun run build` of
   its App;
5. its data repository from the release's `templates/data-repo/`, validated
   and pushed;
6. a start by this account's own user service manager, until healthy;
7. one read and one write through the App's HTTP API, the write landing in
   `db/` as a draft;
8. a stop the App's status confirms, then `db/` deleted, and a start that
   clones the data again (Lazurio/LazurioPlatform#1442) and runs healthy;
9. a stop the status confirms again.

After the guide's removal no file the release lacks may be left; otherwise
the run fails and names them. A stop counts only by Lazurio's own answer that
the unit's control group is empty (`group-stopped`) or nothing of it is
managed (`not-managed`). Every start attempt counts as possibly live until
such a stop, whatever the start answered. The temporary directory is removed
only once that stop is confirmed; otherwise the run fails and names the
directory for a person. Failing to write the evidence never keeps the cleanup
from running.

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

What differs between templates is its profile in `qualify.ts`:

- the personal slug, which is `planning` for Mission Control because
  `mission-control` is reserved (#1436);
- how its data repository starts;
- the one write through its API.

A template without a profile is refused.
