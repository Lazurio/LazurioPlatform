# Moving a personal module into an Organization (proposal)

**Status: a proposal for review, not decided and not built.** Nothing in it
runs. Until the move is qualified and decision 0245 is amended with it,
nothing moves from a Personal Environment into an Organization, and agents
promise no move
([0261](decision-register.md#0261--a-personal-module-is-the-same-module-as-an-organizations-one-person-no-production-and-a-planned-move-into-an-organization),
[0245](decision-register.md#0245--who-is-who-in-an-organization-its-deployment-repo-holds-the-boundaries-of-trust-and-lazurio-auth-holds-their-use)).
The target for the move is February 2027; this document is what is to be
ready by the end of January.

## What it proposes

A person moves one of their personal modules, with its data, into an
Organization that accepts it. The module keeps its repositories and their
history: the repositories are transferred on GitHub, never copied. After the
move it is an ordinary module of the Organization in `workspace/<slug>`,
running as the development version in the Organization's Environments.
Whether it also becomes an Application is the Organization's own decision
afterwards, as for any module.

**Form: a guide, not a tool.** The move discards one structure and builds
another, so an agent does it by a guide, one module per pull request, and
Lazurio builds no mechanism that moves by itself
([0173](decision-register.md#0173--an-agent-does-restructuring-by-a-guide-scripts-only-add-new-things-or-take-simple-steps)).
The pilot in February uses the guide and the commands that exist today. A
read-only check that computes the map and reports findings may follow if the
pilot shows that computing the map by hand is where it goes wrong; it would
change nothing itself.

**Scope of the first moves.** One module at a time, from a personal slot
`<slug>` into `workspace/<slug>`, with or without repository-db data on
`v3`. A personal Mission Control (`planning`) or design system (`brand`) is
left out of the pilot: an Organization keeps those names for its root slots
(`mission-control/`, `design-system/`), which usually hold its own already.

## Who agrees to what

| Step | Who agrees | Why |
| --- | --- | --- |
| Releasing the module and its data, with their whole history, branches and issues, from the Personalspace | the person who holds the Personalspace | its privacy is theirs alone (0091); a transfer shows everything in the repositories to the Organization |
| Accepting the repositories and who in the Organization reads and changes them | an active Owner of the Organization (who also creates its modules today) | the Organization's boundary of trust (0245) |
| Each transfer on GitHub, each grant, each merge | the person who may do it, or an agent on their explicit word for that step | each is a Publication; a transfer cannot be relied on to be undone |
| Switching over: the module's slots become `active` in the Organization | the Owner, after the checks below | from then on the Organization's copy is the one that writes |
| Removing the personal slot | the person | their Personalspace |

## The procedure

1. **Choose.** The person names the module, its data repository and the
   Organization. A module whose data come from someone else, or whose app
   relies on the person's own accounts, waits. `lazurio module readiness`
   lists what ties it to the personal space (MS-20: `portability-owner`,
   `portability-address`, `portability-sibling`); those are fixed in the
   module first, by its own pull request. That its data live only in
   `<slug>-data` is checked by review.
2. **The map, a dry run.** Nothing is written. The agent writes down, from
   the live sources:

   | What | From | To |
   | --- | --- | --- |
   | `company` in `lazurio.module.json` and `lazurio.runtime.company` | the person's login | the Organization's slug |
   | runtime id | `personalspace-<slug>-v<N>` | `<organization>-<slug>-v<N>`, the same generation |
   | port leases | each lease in 23000–23099 | a free port of the Organization's pool, the lease ids kept |
   | code repository | `<login>/<slug>` | `<GitHub organization>/<slug>` |
   | data repository and `data_repo` in `repository-db.yaml` | `<login>/<slug>-data` | `<GitHub organization>/<slug>-data`, its branch (`v3`) kept |
   | slots | the Personalspace's `<slug>` and `<slug>/db` | the root's `workspace/<slug>` and `workspace/<slug>/db`, as `lazurio module create` writes them |
   | Teams | none | the Teams the Owner names, for code and data apart, from the Organization's real list |
   | secrets | the names `lazurio.runtime` declares | the same names; their values are entered in the Organization's vault, never copied from the person's |

   The Organization's slug and its GitHub organization are two values and
   both are read, never assumed equal. A collision (a slot, a directory or a
   repository of that name in the Organization, a reserved slug) stops the
   map. The map, with the source commits of `main` and the data branch,
   goes to both people who agree.
3. **Freeze.** The personal module is stopped. Its unpublished drafts are
   published on the person's word or stay in the personal checkout and are
   lost to the move; nothing is published without that word. The final
   commits of the code's `main` and the data branch are recorded. The
   repositories stay private.
4. **Transfer.** Both repositories are transferred to the Organization on
   GitHub. Before it, the rights, names and visibility are checked live
   again. This is the step from which the old boundary cannot be counted on
   to come back.
5. **Rewrite, without activating.** One pull request to the module rewrites
   `company`, the runtime id, the leases and `data_repo`. One pull request
   to the Organization's root declares the slots as `planned`, with the
   Teams. Nothing else in the module changes.
6. **Verify.** The transferred repositories are private, the Teams have the
   rights the Owner named, the data branch's commit equals the frozen one,
   the data's validation passes (`validate:data`), and from a clean checkout
   the module starts on its new port with its data mounted, its health
   passes and representative records read as before. No write goes to the
   shared data branch during the checks.
7. **Switch over.** With the record of the checks, the Owner approves the
   slots becoming `active`; before that the agent checks what the
   Organization's application host does with a newly active module with an
   app, so that no production starts that the Owner did not decide on.
   Afterwards the person's pull request removes the personal slot. The old
   local checkout stays stopped and is removed only by its own decision.

After the first write in the Organization the way back is closed: starting
the personal copy again would make two histories of the same data. A fault
from then on is fixed in the Organization.

## When it stops halfway

The state is where it already lives: on GitHub (who owns each repository,
the pull requests and their merges, the commits of the branches) and in one
**move record**, an issue in the person's Personalspace repository, private
to them. Before each step the agent writes there what it is about to do and
the expected state, and after it what it observed: the map, the frozen
commits, the repositories' ids, the links to the consents and to the pull
requests. After a fall the agent first compares the record with GitHub and
continues from the first step whose result is not there. A difference from
the map stops everything until both people agree again. Until the switch,
neither copy writes: the personal one is frozen and the Organization's slots
are only `planned`.

## Safeguards

Needed: the two explicit consents and the Owner's switch, rights checked
live before each step, one writer at any time, the frozen commits and their
comparison, the data's validation, the collision check at the map and again
before the switch, secrets never carried across.

Not needed for one module at a time: a central port registry, a server of
its own, automatic rollback of a transfer, a state store beside GitHub and
the move record, moving several modules in one run.

## What changes in the documents once it is qualified

- 0245 gets a narrow amendment: a person may move their own personal module
  and its data into an Organization that accepts it, by this guide, with
  the consents above; nothing else moves.
- The sentences that nothing moves yet (0261, 0245, and the Module
  Standard's [Portability between spaces](module-standard.md#portability-between-spaces)
  once it is merged) are replaced by a link to the guide.
- No code of the Platform is removed by the move: the personal pool, the
  custody check of a personal data mount and the reading of data slots are
  used by the personal modules that stay.

## Not known yet

- How GitHub carries over collaborators, a repository's settings and its
  links when it is transferred into an Organization with its own rules,
  and whether an Organization's rules allow transfers in at all.
- What the Organization's application host does with a newly active module
  that has an app and whether something keeps it from production until the
  Owner decides (0249).
- Which Environment's branch of the data the Organization's STAGING uses
  right after the switch.

The pilot answers these on a trial module with trial data before any
person's module moves.
