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

It adopts the release exactly as the template's own `docs/adoption.md` says
for the personal space, through the product's own code:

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
8. a stop, `db/` deleted, and a start that clones the data again
   (Lazurio/LazurioPlatform#1442) and runs healthy.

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
