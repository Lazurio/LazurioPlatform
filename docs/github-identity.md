# Which GitHub account an agent uses

**Decided, not yet fully deployed.** Under [decision 0254, points 13–15](decision-register.md#0254--sign-in-and-access-the-passport-each-organizations-door-and-what-follows),
when a person connects a GitHub account in a Work or Autonomous Environment,
all agents there act under that account. The whole Environment is the access
boundary (0172).

The decision removes the linked GitHub account requirement for entry to Work,
Autonomous, Team and Sensitive Environments. Ordinary chat and work with an
agent need no GitHub account. GitHub is needed for direct work with source
code. The [default sign-in path](#7-entry-today-and-under-decision-0254) still uses GitHub.

## 1. What GitHub identifies

| # | What | Decided by | What GitHub shows | Forgeable from inside the Environment |
| --- | --- | --- | --- | --- |
| 1 | **The identity that connects to GitHub**: the credential behind an API call or `git push` (a `gh` OAuth token, a GitHub App user token, an installation token, a machine account's token, an SSH key) | the Environment's sign-in, the broker | the account or App that owns the credential | no |
| 2 | **The visible author of a commit** (`author` and `committer`) | local Git configuration, a signature | free text matched by e-mail. "Verified" only with a signing key; a bot's signature only for commits made through the API without custom author or committer | **yes** |
| 3 | **The author of an issue, comment, review or pull request** (the actor) | the identity in row 1 | the account, or `<app>[bot]`; for an App user token, the person | no |
| 4 | **The executing agent** (Codex, Claude Code, a MausBot bot, a T3 Code thread) | Lazurio | nothing; only a signature line in text | **yes**, the signature is text |
| 5 | **The user** the agent acts for (the assigned person, a Team, the responsible Owner or Admin) | the assignment, held by the Organization’s door under 0254 | nothing, unless it coincides with row 1 | depends on the path |
| 6 | **The user's current rights** (membership, grants, Teams, the boundaries of 0245) | GitHub Teams and grants today. Under 0254 the Organization’s door holds grants within the Deployment Repo’s boundaries | GitHub checks the credential in row 1 and cannot verify the agent’s mandate | no; reach is not a mandate |

GitHub authenticates the credential and records the actor. A review under a
signed-in account identifies that account. The same account can be used by a
person or by an agent, so the actor alone cannot tell a reader which ran the
task. Commit metadata and a signature line in a comment cannot establish that
distinction either.

## 2. Target by kind of Environment

| Environment | GitHub access under 0254 |
| --- | --- |
| Personal | The person keeps their own sign-in. |
| Work | Ordinary chat and work with the agent can proceed without a personal GitHub account. If an account is connected, the agent uses it. |
| Work with automations (Autonomous) | Agents and automations can use the signed-in account across the Environment. |
| Team and Sensitive | Only the Environment's machine identity can be used. No personal sign-in. |

Every Environment must have a distinguishable identity on GitHub. A person
who connects an account keeps its real identity. Agents use that account
without a second identity or a new choice for each action. The credential
requirements in section 5 apply only when a machine identity acts.

## 3. What other GitHub users see

- **Connected account.** The agent acts as the actual account. For example,
  a reviewer signed in with a full GitHub user account can review and decide
  within its mandate. The review carries that account's real GitHub identity.
  No separate bot account or new account prompt is required for each review.
- **Machine identity.** GitHub must distinguish one Environment's machine
  identity from another's. Give it a neutral public name without customer
  data or a person's name. A shared bot and a different trailer per
  Environment cannot provide distinct GitHub actors. Under 0254, Lazurio's
  GitHub App must issue short-lived credentials for that Environment, limited
  by the Organization's record. Lazurio must record who made the change and
  in which Environment. Authors cannot approve their own changes in any
  Environment, regardless of the account used.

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

Follow 0252 as amended by 0254 for removal. Verify the end of access for each
credential actually in use, including issued tokens and running sessions.
Removing access to one Environment does not by itself revoke independent
GitHub grants elsewhere.

## 5. Machine access to code and visible attribution

Decision 0254 requires both of the following when an Environment uses a
machine identity.

- **Access to code.** Lazurio's GitHub App issues short-lived credentials for
  the specific Environment. The Organization's record limits which repositories
  and permissions the credentials cover. A machine account's own token cannot
  replace this grant.
- **Visible identity.** GitHub must show a distinct, neutrally named actor for
  each Environment. Lazurio must also record the person and Environment
  behind each change. That internal record alone cannot distinguish actors
  on GitHub.

**Open implementation question.** How will GitHub show which Environment
acted when Lazurio's App issues the credentials? GitHub [attributes API calls made with an installation token to the App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation).
Two installations of the same App therefore show the same actor, even
with separate tokens, permissions and rate limits. Changing a commit's
author or adding a trailer to a comment does not change that actor.

### GitHub constraints

| Constraint | Consequence for verification |
| --- | --- |
| Installation tokens | A token expires after one hour. Check its actual repository and permission scope against the Organization's record. |
| Primary REST API rate limit | GitHub counts requests with installation access tokens **per installation**. The limit is 15,000 requests per hour for a GitHub Enterprise Cloud organization. Elsewhere it starts at 5,000 and scales with repository and user counts up to 12,500 per hour. |
| Registration | Each user or organization can register up to **100 GitHub Apps**. App names must be unique and at most 34 characters. If using a manifest, complete the entire flow, including the temporary code exchange, within one hour. |
| Review | An App cannot be a code owner. Check the repository's rules before counting any approval. |

For example, one App installed in 100 organizations has 100 separate
primary REST rate limits for installation tokens. GitHub attributes API
requests from all 100 installations to the same App.

## 6. How to verify the target

Use test accounts and invented data in reference Organizations.

1. Complete ordinary chat and work with an agent without a personal GitHub
   account in Work and Autonomous Environments. Check that the Personal
   Environment keeps its own sign-in.
2. Connect an account in a Work Environment and repeat in an Autonomous
   Environment. Have different agents submit a comment and a permitted
   review in separate tasks. Include an unattended run. GitHub should show
   the connected account each time without a second identity or repeated
   account selection.
3. For two Environments using machine identities, verify that Lazurio's
   GitHub App issues short-lived credentials for each. Check the expiry
   and allowed repositories and permissions against the Organization's
   record. Confirm that access outside that scope fails. Team and Sensitive
   Environments must offer only the machine path.
4. Compare the actors GitHub shows on issues, comments, reviews and pull
   requests from the two Environments. Require distinct neutral identities.
   As a negative test, use installation tokens from the same App in two
   Organizations. The shared App actor fails this check even though the
   installation IDs differ.
   Check commit authors, committers and signatures separately. Verify that
   Lazurio records the person and Environment for each change.
5. Verify that signing in alone cannot authorize Publication. Check that
   authors cannot approve their own work through either identity and that
   a reviewer has permission to review another author's change.
6. Remove a person's access during a task under 0252 as amended by 0254.
   Verify that the person can no longer reach repositories through that
   Environment. Record when new credentials are refused, existing ones
   expire or are revoked, and running sessions end. Check that independent
   GitHub grants elsewhere are unchanged.

Record the version, steps, expected and actual results, with no customer data.

## 7. Entry today and under decision 0254

**During the transition.** The default Lazurio sign-in uses GitHub. The
earlier assignment contract requires a linked account with at least read access
to the Organization's root repository. The current stock assignment path
requires the GitHub provider to be enabled. It can assign a Work Environment
to an eligible Organization member without a linked account. It still checks
the link for a Personal Environment. A Work assignment alone does not establish that the member can sign in without GitHub.
Check the actual sign-in and entry path, including GitHub Team membership
where the [Team entry check](environment-access.md#identity-network-and-entry-are-distinct) still uses it.

**Under 0254, point 15.** The [amendment to 0245](decision-register.md#0245--who-is-who-in-an-organization-its-deployment-repo-holds-the-boundaries-of-trust-and-lazurio-auth-holds-their-use)
removes the linked-account condition for assignment and entry to Work,
Autonomous, Team and Sensitive Environments. It remains for Personal
Environments. The exception for Personal Environments outside all
Conglomerates' tailnets (entry with a Lazurio account alone) is still planned. The onboarding description in [0207](decision-register.md#0207--people-see-three-kinds-of-environment-buddy-names-the-personal-product)
reflects the earlier requirement.

**First task in Chat.** An admitted member can [start a task under 0201](decision-register.md#0201--environment-onboarding-the-basics-first-ai-first-cli-sign-in-in-the-environment-browser-and-a-lasting-lazurio-sign-in)
in an assigned Work Environment once AI is connected and Chat is available,
even before signing in to the local GitHub CLI. Linking GitHub to a Lazurio
account and signing in to the CLI are separate steps. Direct work with source
code requires the [acting identity's repository permissions](#4-access-authority-and-removal).
Opening Chat grants no such permissions or consent to publish.

### Related decisions and implementation checks

- **0147 and 0148.** Review the shared App and commit attribution for Team
  Environments against the requirement for distinct machine actors.
- **0169.** Check the automation's mandate separately from the account
  available throughout the Environment.
- **0102, F48 and F72.** Check writer attribution, sign-in scope and proof of
  removal for the credential in use.
- **0172 and 0252.** The Environment remains the boundary. For sessions and
  removal, read 0252 with the amendments in 0254.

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

## 9. GitHub sources (read 2026-12-13)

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

### Other open implementation questions

- whether an App's approval counts toward required reviews;
- whether an App can be an assignee or a requested reviewer;
- whether suspending an installation invalidates issued tokens at once;
- whether Lazurio can revoke a person's user token before it expires;
- which audit events identify both the App and the person for a user token;
- whether a private App's public profile reveals its owning Organization.
