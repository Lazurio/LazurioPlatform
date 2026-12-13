# Founding an Organization: the plan

`lazurio organization create <GitHub login> --plan` states, without writing
anything, how a new Organization of Lazurio is founded: from one founding
source and one released Organization root template
([Organization Root Standard](organization-root-standard.md)). It is the
first part of founding in the Platform. The command that carries the plan out
(`--apply`) does not exist yet, and nothing here decides who may run it.

## Inputs

- **The founding source** (`lazurio.organization-founding.v1`, a JSON file):
  the Organization's GitHub login and name, its Owners (their GitHub logins),
  its Teams with exactly one default Team (without `teams`, one default Team
  `workspace` named like the Organization), and the template release:
  repository, release and full commit.
- **The template checkout**: a clean Git checkout of that release. The plan
  reads the committed files at `HEAD`, never the working directory, and
  writes nothing into the checkout, not even Git's index. It refuses a
  checkout with local changes or with a file that is neither tracked nor
  ignored by the template's own committed `.gitignore` rules (local
  `.git/info/exclude`, `core.excludesFile` and untracked `.gitignore` files
  do not exempt untracked files), at another commit, of another
  release or another template, whose commit carries no tag `v<release>`,
  whose `origin` is not the named GitHub repository, or whose managed files
  differ from its `lazurio.template.json`. The tag and the origin are local:
  anyone can create them without GitHub, so they only catch a wrong
  checkout and are no evidence of provenance. That the commit and the tag
  belong to the named repository on GitHub, and that the tag is a published
  GitHub Release, needs a trusted read of GitHub; the plan records both as
  not verified and lists them among what it does not state yet.
- **Optionally, GitHub's observed state** (`lazurio.organization-observed.v1`):
  whether the login exists, its active and invited Owners, its repositories and
  its Teams. An Organization that exists is observed whole: a list that was not
  read is unknown, not empty, and the state is refused. In this round the
  state is a recorded file; a live read of GitHub is a later round.

## What the plan states

- The root repository `<login>/<login>_GEN4`, private, with `main`, and its
  initial content file by file with each file's digest: the template's
  committed files (managed or not), without its `template_only` files, and the
  two generated manifests.
- The generated `lazurio.organization.json` and `modules.manifest.json`. They
  come from the template's own manifests with the source's identity and Teams,
  and are accepted only when the readers every Lazurio uses accept them: the
  canonical reader, and the root resolution, which must resolve the root as
  `current`. There is no second generator.
- The Teams, and how each standard slot of the template is founded: a module
  slot by `lazurio module create <login>/<slug> --stack <stack> --teams
  <default Team> --dry-run` (with `--data` where the slot has a data slot),
  then `--confirm` with the dry run's digest once a person confirms it; the
  data slot by its parent; and a restricted slot (`infra`) by an Owner. A
  slot that names the template's default Team gets the Organization's
  default Team, also where the Organization has a non-default Team of the
  same name. The dry run is not runnable as it stands: `<stack>` is the
  stack of the slot's template's Marketplace release, which this plan does
  not read yet, and the plan lists it among what it does not state yet.
- What a later `--apply` would do, in order, and what only an Owner can do:
  create the GitHub Organization new, be an active Owner of it, confirm the
  plan's digest, install Lazurio's GitHub application and select its
  repositories, and found the restricted repository.
- What a founded Organization needs that this plan does not state yet:
  repository settings, the default branch's ruleset, the Teams' grants on the
  root, and a live read of GitHub.

The plan has a digest. The same source and the same release give the same
plan and digest from any clean checkout of that release; `--expect <digest>`
fails when anything changed. An Owner confirms that digest before anything is
created.

## Comparing with GitHub

With `--observed`, the plan names every deviation as `refused` (founding must
not go on) or `owner` (an Owner's step is still open), and gives a status
`refused`, `waiting-for-owner` or `ready`:

- a different login is refused without comparing the other Organization's
  state; the same login spelled with other capitals is also refused (the
  source names the login exactly as GitHub does), while still comparing that
  Organization's observed state;
- an existing GitHub Organization with any repository is refused and never
  adopted, also where a repository's name matches a planned one: a name is no
  proof that the repository belongs to this founding. A GitHub Organization
  for Lazurio is created new, and one that holds historical source code is
  not connected (decision
  [0254](decision-register.md#0254--sign-in-and-access-the-passport-each-organizations-door-and-what-follows),
  point 11);
- an Organization whose root already exists is founded already; check it with
  `lazurio organization check` in its root instead;
- a login that does not exist yet, an Owner who has not accepted the
  invitation, an Owner on GitHub the source does not name, and an invitation
  to own the Organization for a person the source does not name are the
  Owner's to resolve;
- any Team that already exists on GitHub is refused for the same reason.

## GitHub and Chat

The plan asks for the GitHub accounts of the Owners only. Ordinary work in
Chat and with an agent needs no GitHub; GitHub is needed only for direct work
with source code (decision 0254, point 15). Members are not named in the
founding source, and their access comes from the Organization's record, not
from this plan.
