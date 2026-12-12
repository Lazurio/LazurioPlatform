# Which GitHub account an agent uses

**Status — proposal for review, clarified 2026-12-12.** In a Work Environment
or an Environment with automations, the agent acts under the GitHub account
signed in there. The whole Environment is the access boundary (0172).
Approval of the work priorities did not approve the earlier identity proposal.
Changes to the agreement and rules still need separate confirmation.

This document changes no access, code or decisions. The new rules take effect
only after confirmation and updates to both [the register](decision-register.md)
and the corresponding Auth contract. Until then, 0245 still requires a linked
GitHub account to enter an Organization's Environment. This describes the
target, without making a claim about deployment.

## 1. What GitHub identifies

| # | What | Decided by | What GitHub shows | Forgeable from inside the Environment |
| --- | --- | --- | --- | --- |
| 1 | **The identity that connects to GitHub**: the credential behind an API call or `git push` (a `gh` OAuth token, a GitHub App user token, an installation token, a machine account's token, an SSH key) | the Environment's sign-in, the broker | the account or App that owns the credential | no |
| 2 | **The visible author of a commit** (`author` and `committer`) | local Git configuration, a signature | free text matched by e-mail. "Verified" only with a signing key; a bot's signature only for commits made through the API without custom author or committer | **yes** |
| 3 | **The author of an issue, comment, review or pull request** (the actor) | the identity in row 1 | the account, or `<app>[bot]`; for an App user token, the person | no |
| 4 | **The executing agent** (Codex, Claude Code, a MausBot bot, a T3 Code thread) | Lazurio | nothing; only a signature line in text | **yes**, the signature is text |
| 5 | **The user** the agent acts for (the assigned person, a Team, the responsible Owner or Admin) | the assignment in Lazurio Auth | nothing, unless it coincides with row 1 | depends on the path |
| 6 | **The user's current rights** (membership, grants, Teams, the boundaries of 0245) | GitHub Teams and grants; in the target Auth and the Deployment Repo | GitHub checks the credential in row 1 and cannot verify the agent’s mandate | no; reach is not a mandate |

GitHub authenticates the credential and records the actor. A review under a
signed-in account identifies that account. The same account can be used by a
person or by an agent, so the actor alone cannot tell a reader which ran the
task. Commit metadata and a signature line in a comment cannot establish that
distinction either.

## 2. Target by kind of Environment

| Environment | GitHub access under the clarified target |
| --- | --- |
| Personal | The person keeps their own sign-in. |
| Work | Ordinary chat and work with the agent can proceed without a personal GitHub account. If an account is connected, the agent uses it. |
| Work with automations (Autonomous) | Agents and automations can use the signed-in account across the Environment. The agreement on the agent's own identity needs a separate amendment. |
| Team and Sensitive | Only the Environment's machine identity can be used. No personal sign-in. |

Every Environment can have its own distinguishable machine identity. A
connected account does not require a second identity alongside it. The
earlier suggestion to choose an account for each action and keep its sign-in
away from agents has been withdrawn.

## 3. What other GitHub users see

- **Connected account.** The agent acts as the actual account. For example,
  a reviewer signed in with a full GitHub user account can review and decide
  within its mandate. The review carries that account's real GitHub identity.
  No separate bot account or new account prompt is required for each review.
- **Machine identity.** GitHub must distinguish one Environment's machine
  identity from another's. Give it a neutral public name without customer
  data or a person's name. A shared bot and a different trailer per
  Environment cannot provide distinct GitHub actors.

## 4. Access, authority and removal

Under 0172 all agents in the Environment can use the available sign-in,
including in later tasks and unattended runs. A thread or a helper process
inside it cannot promise isolation from those agents. An account with a
different access boundary belongs in a separate Environment.

GitHub enforces the account's permissions. The agent must also respect its
assignment, the user's current rights when acting for them, the Organization's
mandate for automation and repository rules. Signing in grants no consent to
Publication, no right to approve one's own work and no additional permissions
outside the Environment.

Existing removal rules (0252) still apply. Verify the end of access for each
credential actually in use, including issued tokens and running sessions.
Removing access to one Environment does not by itself revoke independent
GitHub grants elsewhere.

## 5. Options for a distinct machine identity

These options apply when the Environment uses a machine identity. The
implementation remains open.

| | A GitHub App per Environment | A machine account per Environment |
| --- | --- | --- |
| Actor on GitHub | the Environment's `<neutral-name>[bot]` | the Environment's account |
| Neutral public name | the App name is unique across GitHub and at most 34 characters: an opaque slug | a distinct neutral login |
| Commit attribution | commits through the API without custom author are verified as the App | a signing key of the account |
| Registration | Each user or organization can register up to **100 GitHub Apps**. If using a manifest, complete the entire flow, including the temporary code exchange, within one hour. | Under the Terms of Service, a person creates the account and is responsible for it. Each person may have **at most one free machine account**. |
| Primary REST API rate limit | GitHub counts requests with installation access tokens **per installation**. The limit is 15,000 requests per hour for a GitHub Enterprise Cloud organization. Elsewhere it starts at 5,000 and scales with repository and user counts up to 12,500 per hour. | A personal access token normally uses the account's limit of 5,000 requests per hour. |
| Cost and custody | one private key per Environment: needs one broker or a key service first, with rotation and removal ([github-app#29](https://github.com/Lazurio/github-app/issues/29)) | 2FA and recovery per account. For example, a machine account that joins an organization on GitHub Team uses one paid seat in that organization. |
| Code owner, counted approval | an App cannot be a code owner; whether its approval counts is to be verified | depends on repository permissions and rules |
| Removal | the broker stops issuing, the installation is suspended or the App deleted; an issued installation token lasts up to one hour | removed from the Organization or blocked |

A full GitHub user account can be a reviewer where an App cannot. Verify
the required role and branch rules before choosing a machine identity.

For example, one App installed in 100 organizations has 100 separate
primary REST rate limits for installation tokens. GitHub attributes API
requests from all 100 installations to the same App.

## 6. How to verify the target

Use test accounts and invented data in a reference Organization.

1. Complete ordinary chat in a Work Environment without a personal GitHub
   account. Check that the Personal Environment keeps its own sign-in.
2. Connect an account in a Work Environment and repeat in an Environment
   with automations. Have different agents submit a comment and a permitted
   review in separate tasks. Include an unattended run. GitHub should show
   the connected account each time without a second identity or repeated
   account selection.
3. Check two distinct machine identities on commits, issues, comments,
   reviews and pull requests. Verify their neutral public names and GitHub
   actors. Check commit author and committer separately. Team and Sensitive
   Environments must offer only the machine path.
4. Verify that sign-in alone cannot authorize Publication or self-approval.
   Check the reviewer's actual permissions on another author's change.
5. Exercise removal during a task under 0252. Record when new access is
   refused, issued credentials expire or are revoked, and running sessions
   end. Verify that unrelated external grants have not changed.
6. For the machine option being tested, check quotas, key custody and the
   number of Apps or seats required.

Record the version, steps, expected and actual results, with no customer data.

## 7. Decisions to reconcile separately

- **0245 and 0207.** The clarified target replaces the part of the 2026-11-23
  proposal that reserved personal sign-in for Personal Environments. The
  current linked-account condition remains in force pending the changes
  described above. [The register draft](https://github.com/Lazurio/LazurioPlatform/pull/1365)
  is maintained separately.
- **0147 and 0148.** Review the shared App and commit attribution for Team
  Environments against the requirement for distinct machine actors.
- **0169.** Reconcile the persona account and automation agreement with
  access to the signed-in account throughout the Environment.
- **0102, F48 and F72.** Check writer attribution, sign-in scope and proof of
  removal for the credential in use.
- **0172 and 0252** remain unchanged.

## 8. Related work

- [github-app#19](https://github.com/Lazurio/github-app/issues/19) examines
  how to limit a credential to an Organization.
- [github-app#20](https://github.com/Lazurio/github-app/issues/20) covers
  the restriction on merging from a Team Environment.
- [github-app#27](https://github.com/Lazurio/github-app/issues/27) covers
  recording token issuance and refusals.
- [github-app#29](https://github.com/Lazurio/github-app/issues/29) covers
  custody and rotation of App keys.
- [github-app#36](https://github.com/Lazurio/github-app/pull/36) covers
  CI access for an applications host, separate from the Environment's account.

## 9. GitHub sources (read 2026-12-12)

- [Terms of Service, B.3 Account Requirements](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service)
- [Registering a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app): up to 100 Apps per user or organization; names unique, at most 34 characters
- [Registering a GitHub App from a manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest): the optional manifest flow must finish within one hour, including code exchange
- [Installation access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app): one hour; narrowed to repositories and permissions
- [Refreshing user access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens): eight hours, refresh token six months
- [Suspending an installation](https://docs.github.com/en/apps/maintaining-github-apps/suspending-a-github-app-installation)
- [API attribution for an App installation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation)
- [REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- [About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
- [Commit signature verification, bots](https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification)
- [Organization audit log](https://docs.github.com/en/organizations/keeping-your-organization-secure/managing-security-settings-for-your-organization/reviewing-the-audit-log-for-your-organization)
- [Accounts that consume a license on GitHub Team](https://docs.github.com/en/billing/reference/github-license-users)
- [GitHub pricing](https://github.com/pricing)

The following questions remain open.
- whether an App's approval counts toward required reviews;
- whether an App can be an assignee or a requested reviewer;
- whether suspending an installation invalidates issued tokens at once;
- whether Lazurio can revoke a person's user token before it expires;
- how GitHub marks steps made with an App user token;
- whether a private App's public profile reveals its owning Organization.
