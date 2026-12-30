# Founding an Organization

`lazurio organization create <GitHub login> --plan --name <name>` shows what
founding a new Organization creates on GitHub. It creates nothing. The command
that carries a confirmed plan out does not exist yet.

## What it reads

GitHub is asked live, by GET only, as the account `gh` is signed in with.

- **The GitHub Organization.** It does not exist yet, or it is new and empty.
  One that holds any repository or Team is refused and never taken over
  ([0254](decision-register.md#0254--sign-in-and-access-the-passport-each-organizations-door-and-what-follows),
  point 11). A repository with a planned name is no exception, because a name
  does not prove whose the repository is.
- **The root template**, `OrganizationTemplate_GEN4`: its latest published
  release or the one named by `--template-version`, the commit its tag names on
  GitHub, and the files of that commit, each compared with Git's id of its
  content. The account needs read access to the template.
- **The app templates** the
  [Marketplace](marketplace.md#the-registry-lazuriomarketplace) offers now. The
  commit it records must be the commit of the published release on GitHub.
- **The port ranges and leases** of the Organizations in this Folder. Where
  one cannot be read, there is no plan.

What GitHub refuses, does not answer or shows only to an Owner is reported as
unknown and there is no plan. Only an active Owner sees that an existing
Organization is empty. A repository that is seen refuses it for anyone.

## What the plan states

- The root `<login>/<login>_GEN4` file by file. The template's list "Po
  založení" is carried out and removed: name, Team, ports, slots and
  `CODEOWNERS`. Only the ids of the Organization and of the root repository are
  left, because GitHub assigns them at the founding.
- Knowledgebase, Mission Control with its data, and Design System: the exact
  template release and commit, the stack and the port. Their slots come from
  the generator of `lazurio module create`. The slot `infra` stays planned,
  because Lazurio Machines founds the Deployment Repo.
- One Team with Write on each of these repositories. It also reviews the root.
- The settings of every repository and the rules of the root's `main`. GitHub
  Free has no branch rules for private repositories, and the plan says so
  ([0232](decision-register.md#0232--access-to-a-module-has-levels-an-organization-admin-locks-a-module-and-a-lost-grant-removes-the-environments-copy)).
- The steps only an Owner can do, and the texts only a person can write.
- A digest of all of it. The same input and state give the same digest.

The planned root passes `lazurio organization check` before the plan is shown,
without a single finding. A warning is enough to refuse it.

`--ports` changes the proposed range. The command sees the Organizations of
this Environment only, so a person who has others confirms that none uses it.
