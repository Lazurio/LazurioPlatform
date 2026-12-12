# GitHub identities by kind of Environment: today, target and an open proposal

**Status: proposal for review before any implementation.** Nothing in this
document is decided by it, built or deployed. The numbered decisions in
[the register](decision-register.md) stay the norm. Where this document
names an amendment of an entry, that amendment needs a decision of the
product owner and its own pull request to the register. Today's condition of
0245 (a person enters an Organization's Environment only with a linked
GitHub account) applies until such a change.

## 1. Six things that are not one identity

| # | What | Decided by | What GitHub shows | Forgeable from inside the Environment |
| --- | --- | --- | --- | --- |
| 1 | **The identity that connects to GitHub**: the credential behind an API call or `git push` (a `gh` OAuth token, a GitHub App user token, an installation token from the broker, a machine account's token, an SSH key) | the Environment's sign-in, the broker | the account or App that owns the credential | no |
| 2 | **The visible author of a commit** (`author` and `committer`) | local Git configuration, a signature | free text matched by e-mail. "Verified" only with a signing key; a bot's signature only for commits made through the API without custom author or committer | **yes** |
| 3 | **The author of a comment, review or pull request** (the actor) | the identity in row 1 | the account, or `<app>[bot]`; for an App user token, the person | no |
| 4 | **The executing agent** (Codex, Claude Code, a MausBot bot, a T3 Code thread) | Lazurio | nothing; only the signature line of 0218 and the broker's record | **yes**, the signature is text |
| 5 | **The user** the agent acts for (the assigned person, a Team, the responsible Owner or Admin) | the assignment in Lazurio Auth, the preset | nothing, unless it coincides with row 1 | depends on the path |
| 6 | **The user's current rights** (membership, grants, Teams, the boundaries of 0245) | GitHub Teams and grants; in the target Auth and the Deployment Repo | GitHub enforces only their intersection with row 1 | no; reach is not a mandate |

Today a Work Environment folds rows 1, 3, 5 and 6 into the assigned
person's account; row 4 is told apart only by a text signature and row 2 only
by Git configuration. A Team Environment shows rows 1 and 3 as one bot
shared by every Organization (`lazurio-for-github[bot]`) and row 2 as the
Team's pseudo-identity (0148). Neither shows which Environment acted.

## 2. Target and today

| Kind | Target (proposal) | Decided today | Running today |
| --- | --- | --- | --- |
| Ordinary chat in any kind | no GitHub; a Lazurio account is enough | 0245 and 0207 require a linked GitHub account to enter an Organization's Environment | the gateway admits without GitHub; membership, devices, the Dashboard and code rest on GitHub |
| Personal | the person's own sign-in | the same (F19) | the same |
| Sensitive | a machine identity only | the kind is decided, its servicing and GitHub identity are not (0207) | does not exist |
| Team | a machine identity only, **not a bot shared by every Organization** | 0147 and 0148: the shared App Lazurio for GitHub; an App per Team was rejected | the shared bot, one broker per Organization |
| Work | **open**. Proposal: agents act under the Environment's machine identity; the person's own GitHub optionally, for working on sources directly | 0245 requires a linked GitHub account; an amendment that moves code to Lazurio and keeps the person's own GitHub to Personal Environments is drafted, not merged | the person's account (`gh` and an SSH key); F48 is an opt-in pilot |
| Environment with automations | the agent's own machine identity only | 0169: a machine user account of the Organization's Henry | the same |

The optional personal GitHub in a Work Environment departs from the drafted
0245 amendment and needs the product owner's decision before any text of the
register changes.

## 3. Variants of a machine identity

| | V1 One App of Lazurio + broker (today's Team) | V2 An App owned by the Organization + broker | V3 An App per Environment | V4 A machine account per Environment | V5 The person's own GitHub |
| --- | --- | --- | --- | --- | --- |
| Actor on GitHub | `lazurio-for-github[bot]`, shared | the Organization's own `[bot]` | the Environment's `[bot]` | the Environment's account | the person |
| Tells the Environment apart on GitHub | no | no; only the broker's record and a trailer, **to be verified** | yes, natively | yes, natively | no; the agent looks like the person |
| Privacy in public comments | good | good | the App name is public and unique across GitHub (34 characters): an opaque slug, never a person's name | the login is public: same rule | the person's name on every agent action |
| GitHub limits | one installation quota (5,000 to 12,500 requests per hour) shared by the Organization; 5 to 7 requests per token issue | as V1 | **at most 100 Apps registered per owner**; registration from a manifest needs a person's click within one hour; one quota per App | Terms of Service: a person creates it and answers for it, **at most one free machine account per person**; a seat each on a paid plan | 5,000 per hour per person, shared with everything else of theirs |
| Cost | none added | a key and a broker per Organization | a key and a registration per Environment | a seat per Environment on a paid plan, 2FA and recovery per account | none |
| Code owner, required review | an App cannot be a code owner | same | same | can, with Write | can |
| Removal | the broker stops issuing; an issued installation token lasts up to one hour | same, plus suspending the installation | suspend or delete the App | remove from the Organization | only an Owner on GitHub, or revoking the token; Lazurio cannot close it within five minutes |
| Merge by the bot | the brokered `gh` adapter does not refuse `gh pr merge` ([github-app#20](https://github.com/Lazurio/github-app/issues/20)) | same until fixed | same | a ruleset on a paid plan | the person may |

**Proposed for review:**

- **Environment with automations:** V4, as 0169 has it: one machine account
  per such Environment, with 2FA, a member and never an Owner.
- **Team and Sensitive:** V2 as the smallest step that removes the shared
  bot; V3 only where an Organization needs each Environment told apart on
  GitHub itself and stays under 100 Apps. Chosen only after the qualification
  in section 4.
- **Work:** the agents as in Team. The person's own GitHub only as an option
  for working on sources directly, through a user token of a private App the
  Organization owns, which reaches only that App's installation
  ([github-app#19](https://github.com/Lazurio/github-app/issues/19)), over
  HTTPS and without the account's SSH key. Under 0172 every agent of the
  Environment and an Admin's service entry reach that sign-in, and a removal
  cannot close it within five minutes; 0252 names such a way as one that
  cannot be closed.
- **Ordinary chat:** no GitHub credential is issued at all; the broker issues
  one only for an operation on sources.

## 4. Telling an Environment apart: a hypothesis with a way to verify it

This is not offered as a supported mechanism. Only V3 and V4 tell an
Environment apart on GitHub natively. For V1 and V2 a qualification on a
reference Organization with two Environments and invented data decides:

1. For a pull request, a comment, a review and a commit from each
   Environment, record the actor, author, committer and "Verified" state.
2. A commit the broker creates through the API as the App, without a custom
   author, with a `Lazurio-Environment` trailer the **broker** adds (not the
   Environment): is it verified and does it bind the Environment?
3. The broker's record of which Environment got which token. It does not
   exist yet for the Workspace routes
   ([github-app#27](https://github.com/Lazurio/github-app/issues/27)) and is a
   precondition. Compare it with GitHub's audit log (180 days; its API only
   on Enterprise Cloud).
4. Privacy: in a public repository no login, App name, author, trailer or
   signature carries a person's name or e-mail, only an opaque Environment
   id; the mapping to the person stays in Lazurio for the Organization Admin.
5. Removal during running work: remove the assignment while a task runs and
   measure the refusal of the next token (target five minutes, 0252), how
   long an issued installation token still works (up to one hour unless
   revoked; revocation by the broker to be verified), the end of the agents'
   sessions, and for V5 what stays open.
6. Four eyes: the user of the Environment cannot approve the machine
   identity's pull request without a trace, and a ruleset on a paid plan
   refuses a merge by the bot.
7. Quota: requests per operation and per Organization per hour.

Evidence: version, order of steps, expected and actual result, screenshots
without customer data.

## 5. Register entries an accepted proposal would amend

None is changed by this document.

- **0245**: the condition of a linked GitHub account for Work Environments;
  the drafted amendment on code from Lazurio, extended by the choice above.
- **0207**: "GitHub stays a required onboarding step for every person who
  gets an Environment of an Organization".
- **0147 and 0148**: the shared App and the rejection of an App per Team;
  the attribution of commits.
- **0102**: the Mission Control writer and the signed-in person's identity.
- **F48**: the pilot's shared App sign-in, replaced by an
  Organization-owned App for the optional personal path.
- **F72**: the proof that access ended rests on a person's token with the
  scope `repo`; a machine identity needs its own proof.
- **0172 and 0252 stay as they are**; this document only applies them.

## 6. Preconditions in other repositories

- [github-app#20](https://github.com/Lazurio/github-app/issues/20): the
  machine identity never merges.
- [github-app#27](https://github.com/Lazurio/github-app/issues/27): one
  record per issued or refused token.
- [github-app#29](https://github.com/Lazurio/github-app/issues/29): the App
  key copied into a broker per Organization and deployed by hand. V2 keeps a
  key per Organization; V3 multiplies it per Environment and needs one
  broker or a key service first, with rotation and an Organization's removal.
- [github-app#36](https://github.com/Lazurio/github-app/pull/36): the read
  for an applications host is a separate machine identity of CI; if a
  Workspace stops being bound to a Team, its purpose must keep working.

## 7. GitHub sources (read 2026-12-12)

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
- [GitHub pricing](https://github.com/pricing): rulesets, required reviewers and code owners on private repositories from the Team plan

Not verified: whether an App's approval counts toward required reviews,
whether an App can be an assignee or a requested reviewer, whether
suspending an installation invalidates issued tokens at once, and how
GitHub marks actions made with an App user token.
