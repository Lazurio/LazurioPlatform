# GitHub identities by kind of Environment: decided target, open technique

**Status.** The product owner decided the target on 2026-12-12; the
technique is not decided. The explicitly personal step in section 4 is a
proposed technique, not a way for an agent to obtain a person's rights. This document records the target and proposes a
technique for review. Nothing in it is built or deployed, and it changes no
access. The new rules take effect only after both [the register](decision-register.md)
(section 7) and the corresponding Auth contract are updated. Until then,
0245 still requires a linked GitHub account to enter an Organization's
Environment.

## 1. Six things that are not one identity

| # | What | Decided by | What GitHub shows | Forgeable from inside the Environment |
| --- | --- | --- | --- | --- |
| 1 | **The identity that connects to GitHub**: the credential behind an API call or `git push` (a `gh` OAuth token, a GitHub App user token, an installation token, a machine account's token, an SSH key) | the Environment's sign-in, the broker | the account or App that owns the credential | no |
| 2 | **The visible author of a commit** (`author` and `committer`) | local Git configuration, a signature | free text matched by e-mail. "Verified" only with a signing key; a bot's signature only for commits made through the API without custom author or committer | **yes** |
| 3 | **The author of an issue, comment, review or pull request** (the actor) | the identity in row 1 | the account, or `<app>[bot]`; for an App user token, the person | no |
| 4 | **The executing agent** (Codex, Claude Code, a MausBot bot, a T3 Code thread) | Lazurio | nothing; only a signature line in text | **yes**, the signature is text |
| 5 | **The user** the agent acts for (the assigned person, a Team, the responsible Owner or Admin) | the assignment in Lazurio Auth | nothing, unless it coincides with row 1 | depends on the path |
| 6 | **The user's current rights** (membership, grants, Teams, the boundaries of 0245) | GitHub Teams and grants; in the target Auth and the Deployment Repo | GitHub enforces only their intersection with row 1 | no; reach is not a mandate |

Only rows 1 and 3 are proved by GitHub itself. That is why the target below
puts the Environment's identity there, and why a signature inside a shared
account (rows 2 and 4) is not enough.

## 2. The target (decided 2026-12-12)

- **Every Environment has its own identity that GitHub itself tells apart.**
  Every machine step of an Environment (a commit, an issue, a comment, a
  review, a pull request) is authored on GitHub by that Environment's own
  identity. A signature line or a trailer inside an account shared by several
  Environments does not meet the target.
- **In public, a neutral name** that carries no data of the customer and no
  person's name.
- **Personal:** the person's own sign-in.
- **Team and Sensitive:** only the Environment's machine identity.
- **Work and Environment with automations:** the Environment's machine
  identity for its machine steps; the person may in addition connect their
  own GitHub. For an Environment with automations this needs a change of the
  rule that the agent acts under its own identity (section 4).
- **Ordinary chat in a Work Environment** needs no GitHub.

| Kind | Target | The register today |
| --- | --- | --- |
| Personal | own sign-in | the same (F19) |
| Work | own machine identity; personal GitHub optional; chat without GitHub | 0245 requires a linked GitHub account; an amendment keeping a person's own GitHub to Personal Environments is drafted, not merged |
| Environment with automations | own machine identity; personal GitHub optional | 0169: a machine user account of the Organization's Henry, one per Organization |
| Team | own machine identity only | 0147 and 0148: one App shared by every Organization; an App per Team was rejected |
| Sensitive | own machine identity only | the kind is decided, its servicing is not (0207) |

## 3. Two origins on GitHub

| Origin | Actor on GitHub | Commit author and committer | Rights come from |
| --- | --- | --- | --- |
| **A machine step** of the Environment, including everything an automation does and every agent's work that no person chose to sign | the Environment's own identity (its App's `[bot]` or its machine account) under a neutral name | the same identity; for an App, a commit the broker makes through the API, so GitHub verifies it | the identity's own grants from the Organization; in a Work Environment a machine step is in addition bounded by the current rights of the person the agent works for, and in an Environment with automations by the Organization's mandate. Authorship alone never decides what an agent may do |
| **An explicitly personal step**: an action the person chose, in a named task, to take under their own account | the person's account | the person | the person's live rights, narrowed to one Organization |

A reader of a public repository therefore sees from GitHub alone whether a
step was the Environment's or a person's, and which Environment it was.

## 4. Proposed safe technique: personal steps apart from machine work

1. **No personal credential by default.** An Environment starts with its
   machine identity only. Agents and automations always act under it.
2. **No inheritance, no automatic personal rights.** The machine identity
   gets its own grants from the Organization (Teams and repository grants for
   that identity); connecting a personal GitHub never widens them. In a Work
   Environment the person's current rights stay the upper bound of what the
   agent does for them, but the machine identity never acquires them. No other
   person, follow-up task or retry inherits a personal connection; when it is
   unclear who acts, the action stops.
3. **Personal connection only by an explicit choice.** The person starts it
   for a named task and enters the code on github.com themselves (device
   flow). The token is a user token of a private App that the Organization
   owns, so it reaches only that Organization
   ([github-app#19](https://github.com/Lazurio/github-app/issues/19)); HTTPS,
   no SSH key of the account.
4. **Kept apart and short.** The personal sign-in is not exposed as a shared
   tool of the whole Environment: a separate helper holds the personal token,
   not the default `gh` and Git configuration, and binds it to the verified
   person and the named action. Connecting it changes no consent to
   Publication. Only a thread in which the person
   chose it uses it, never an automation or a run without the person. It ends
   with the task, at the latest when GitHub's eight-hour user token expires,
   and at once on a removal. Whether Lazurio can revoke it before then
   (`DELETE /applications/{client_id}/token`) is to be verified.
5. **The honest limit.** Under 0172 access inside an Environment is not
   divided: while a personal token lives there, every agent of the Environment
   and an Admin's service entry can technically reach it. Steps 1 to 4 bound
   that by time and process; they are not a security boundary, and how they
   relate to full entry into an Environment needs its own confirmation. Team
   and Sensitive Environments therefore allow no personal connection. The
   technique stays open.
6. **For an Environment with automations,** the rule that the agent acts under
   its own identity and the person's rights do not pass to it gains one
   sentence: a person who may enter may connect their own GitHub for a named
   task, the steps under it are that person's own acts, and the agent never
   inherits them.

## 5. Variants against the target

**Meet the target:**

| | V3 A GitHub App per Environment | V4 A machine account per Environment |
| --- | --- | --- |
| Actor on GitHub | the Environment's `<neutral-name>[bot]` | the Environment's account |
| Neutral public name | the App name is unique across GitHub and at most 34 characters: an opaque slug | the login: same rule |
| Commit attribution | commits through the API without custom author are verified as the App | a signing key of the account |
| GitHub limits | **at most 100 Apps registered per owner**; registered from a manifest by a person's click in the browser within one hour; one quota per App (5,000 to 12,500 requests per hour) | Terms of Service: a person creates it and answers for it, **at most one free machine account per person**; on a paid plan a seat each; 5,000 requests per hour |
| Cost and custody | one private key per Environment: needs one broker or a key service first, with rotation and removal ([github-app#29](https://github.com/Lazurio/github-app/issues/29)) | a seat per Environment (Team plan 4 USD per user per month), 2FA and recovery per account |
| Code owner, counted approval | an App cannot be a code owner; whether its approval counts is to be verified | can, with Write |
| Removal | the broker stops issuing, the installation is suspended or the App deleted; an issued installation token lasts up to one hour | removed from the Organization or blocked |

**Proposed:** V3 by default for Work, Team and Sensitive Environments. V4 for
an Environment whose identity must be a code owner or give counted approvals,
such as an Organization's Henry. The qualification in section 6 decides.

**Do not meet the target** and are out:

- **One App of Lazurio for every Organization** (0147 today): one bot shared
  by everybody.
- **One App per Organization:** one bot for all Environments of the
  Organization; telling them apart would rest on a trailer or a log, which the
  target excludes.
- **The person's own GitHub for machine steps:** the agent looks like the
  person. It stays only for explicitly personal steps (section 3).
- **A signature or trailer inside any shared account.**

## 6. Verification before anything is chosen

On a reference Organization with two Environments and invented data:

1. A commit, an issue, a comment, a review and a pull request from each
   Environment show on GitHub that Environment's own actor and author, and the
   two differ.
2. The same with an explicitly personal step: GitHub shows the person, and a
   machine step right after it shows the Environment again.
3. In a public repository no actor, App name, login, author, trailer or
   signature carries a customer's data or a person's name.
4. An automation, and an agent's run without the person, cannot use the
   personal token; after the task ends it no longer works.
5. Removal during running work: remove the assignment while a task runs and
   measure the refusal of the next machine token (target five minutes, 0252),
   the life of an issued installation token, the end of the agents' sessions,
   and the end of the personal token.
6. Four eyes: an Environment's identity cannot approve its own pull request,
   and a ruleset on a paid plan refuses a merge by a machine identity
   ([github-app#20](https://github.com/Lazurio/github-app/issues/20)).
7. Quotas and the count of Apps per Organization at the expected number of
   Environments.

Evidence: version, order of steps, expected and actual result, screenshots
without customer data.

## 7. Register changes needed for the target

This document leaves all entries unchanged.

- **0245**: the target of 2026-12-12 replaces only the part of the 2026-11-23
  proposal that reserved personal GitHub sign-in for Personal Environments.
  The new target makes it optional in Work Environments and Environments
  with automations (section 2).
- **0207**: GitHub as a required onboarding step.
- **0147 and 0148**: the shared App, the rejected App per Team and the
  attribution of commits.
- **0169**: one machine account per Organization becomes an identity per
  Environment.
- **0102**: the Mission Control writer and the signed-in person's identity.
- **F48**: the shared App sign-in pilot, replaced by the Organization-owned
  App for personal steps.
- **F72**: the proof that access ended rests on a person's token with the
  scope `repo`; a machine identity needs its own proof.
- **0172 and 0252 stay**; section 4 applies them.

## 8. Preconditions in other repositories

- [github-app#20](https://github.com/Lazurio/github-app/issues/20): a machine
  identity never merges.
- [github-app#27](https://github.com/Lazurio/github-app/issues/27): one
  record per issued or refused token.
- [github-app#29](https://github.com/Lazurio/github-app/issues/29): one copy
  of an App key per broker, deployed by hand; an App per Environment needs one
  broker or a key service first.
- [github-app#36](https://github.com/Lazurio/github-app/pull/36): the read
  for an applications host is a separate machine identity of CI; it must keep
  working when a Workspace is bound to an Environment rather than to a Team.

## 9. GitHub sources (read 2026-12-12)

- [Terms of Service, B.3 Account Requirements](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service)
- [Registering a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app): up to 100 Apps per user or organization; names unique, at most 34 characters
- [Registering a GitHub App from a manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest): a person confirms in the browser, within one hour
- [Installation access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app): one hour; narrowed to repositories and permissions
- [Refreshing user access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens): eight hours, refresh token six months
- [Suspending an installation](https://docs.github.com/en/apps/maintaining-github-apps/suspending-a-github-app-installation)
- [REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- [About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
- [Commit signature verification, bots](https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification)
- [Organization audit log](https://docs.github.com/en/organizations/keeping-your-organization-secure/managing-security-settings-for-your-organization/reviewing-the-audit-log-for-your-organization)
- [GitHub pricing](https://github.com/pricing)

Not verified:
- whether an App's approval counts toward required reviews;
- whether an App can be an assignee or a requested reviewer;
- whether suspending an installation invalidates issued tokens at once;
- whether Lazurio can revoke a person's user token before it expires;
- how GitHub marks steps made with an App user token;
- whether a private App's public profile reveals its owning Organization.
