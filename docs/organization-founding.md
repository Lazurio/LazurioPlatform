# Founding an Organization

`lazurio organization create <GitHub login> --name <name> --plan` shows what
founding a new Organization creates on GitHub and creates nothing. With
`--apply --confirm <digest>` it creates exactly the plan with that digest.

## What it reads

GitHub is asked live, by GET only, as the account `gh` is signed in with.

- **The GitHub Organization.** It does not exist yet, it is new and empty, or
  it holds only what an interrupted founding left. One that holds any other
  repository or Team is refused and never taken over
  ([0254](decision-register.md#0254--sign-in-and-access-the-passport-each-organizations-door-and-what-follows),
  point 11). A repository with a planned name is no exception, because a name
  does not prove whose the repository is.
- **The app templates** the
  [Marketplace](marketplace.md#the-registry-lazuriomarketplace) offers now. The
  commit it records must be the commit of the published release on GitHub.
- **The port ranges and leases** of the Organizations in this Folder. Where
  one cannot be read, there is no plan.

The template of the root is not read from anywhere. It is part of Lazurio
([0251](decision-register.md#0251--organization-roots-move-to-new-organization_gen4-repositories-without-backward-compatibility)),
so the version of Lazurio decides what a new root starts with.

What GitHub refuses, does not answer or shows only to an Owner is reported as
unknown and there is no plan. Only an active Owner sees that an existing
Organization is empty. A repository that is seen refuses it for anyone.

## What the plan states

- The root `<login>/<login>_GEN4` file by file, filled in with the name, the
  Teams, the ports and the slots. Only the ids of the Organization and of the root repository are
  left, because GitHub assigns them at the founding.
- Knowledgebase, Mission Control with its data, and Design System: the exact
  template release and commit, the stack and the port. Their slots come from
  the generator of `lazurio module create`. The slot `infra` stays planned,
  because Lazurio Machines founds the Deployment Repo.
- Two Teams, both without members and both reviewing the root: the default
  Team with Write and `steward` with Maintain on each of these repositories
  ([0169](decision-register.md#0169--henry-and-the-coordinator-of-an-autonomous-environment)).
- The settings of every repository and the rules of the root's `main`. GitHub
  Free has no branch rules for private repositories, and the plan says so
  ([0232](decision-register.md#0232--access-to-a-module-has-levels-an-organization-admin-locks-a-module-and-a-lost-grant-removes-the-environments-copy)).
- The steps only an Owner can do, and the texts only a person can write.
- A digest of all of it. The same input and state give the same digest.

The root passes `lazurio organization check` without a single finding. The tests
of Lazurio hold its template to that, and a founding checks the filled-in root
once more before it pushes it.

`--ports` changes the proposed range. The command sees the Organizations of
this Environment only, so a person who has others confirms that none uses it.

## Carrying the plan out

An Owner decides to found the Organization, reads the plan and confirms its
digest. An agent never runs `--apply` on its own. The command makes the plan
again and writes nothing when its digest differs, when GitHub does not confirm
the active Owner right then, or when the sign-in of `gh` lacks a scope a
founding needs (`admin:org`, `repo`, `workflow`).

Then it goes through these parts in order: the Organization's base permission,
the Teams, the repositories, the access of the Teams, the content of the root
with both ids as one first commit, the content of the Applications, the
settings, and the rules of the root's `main` where the repository itself says
it can have them (0232). Each part is read first, written only where it is
missing and read back. At the end everything is read once more, and the root on
GitHub passes `lazurio organization check` without a finding.

**An Application** starts as its release: the template's history up to the
exact commit, and over it one commit that names the Organization and the port.
The release stays an ancestor of `main`, so later releases arrive as ordinary
merges ([0174](decision-register.md#0174--a-repository-created-from-a-template-keeps-its-lineage-through-merge-commits)). That is what an adoption from the
Marketplace ends with. A release from generation `app/v3` on carries
`templates/data-repo/`, and the data repository starts from it on `v3`. What a
person decides, such as the language, the look and the first content, stays as
the template has it. The command lists it with the adoption guide of that
release.

**An interrupted run** goes on when the same command runs again. There is no
record of it anywhere but on GitHub. The command knows its own Teams and
repositories by the description it gave them, the root also by its manifest,
which names the repository by the id GitHub gave it, and an Application by its
identity and the release in its history. The commit an earlier run started a
repository with must hold exactly the files of the confirmed plan, whatever
people have written over it since. Whatever else
it finds under a planned name stops it. It deletes nothing and overwrites
nothing.

Two things only a person can settle after an interruption. GitHub makes whoever
creates a Team its member. The command takes them out at once, but a run that
ended between the two steps leaves them in, and the next one names them. And
when an app template has a newer release since, or another version of Lazurio
carries another template of the root, the digest is another one, so the person
reads and confirms the plan again. A root an earlier version already started
then stops the run. Its first commit names that version, which finishes the
founding.

## Comparing a founded Organization

`lazurio organization create <GitHub login> --check` reads a founded
Organization and lists what differs from a founding made now. It uses the reads
that end a founding and takes the name, the default Team and the ports from the
Organization's root. That includes the identity and the port of each Application
and the slots the root declares for them. It repairs nothing. Changed descriptions, other
repositories and Teams, a root from an earlier template and any earlier release
of an app template are no
difference. What GitHub does not answer is listed as not known. Only an active
Owner sees enough to run it.
