# The GitHub intake

The intake finds work for the bots of an Environment on GitHub, so that nobody
has to open the app. Plain code polls GitHub under the Environment's signed-in
`gh` CLI and hands one bot only real work: a review request, a new head on a
pull request it reviewed, an assignment, a deployment to approve. No model runs
while there is nothing to do.

It is a service of Lazurio beside Lazurio Bots, not a part of their server
(decision 0268, point 7), and either is released without the other. It hands
work over by the contract `lazurio/work.md` in Lazurio/lazurio-bots, which
`src/intake/bots.ts` speaks.

**State of this document.** What it says is implemented in `src/intake/` and
proven by `tests/intake/`. The rules were taken over from Lazurio/OpenMausBot,
where the intake still runs inside the bots' server. The same service runs the
intake from WhatsApp (`docs/intake-whatsapp.md`), each with its own switch. Not
built yet: who writes the settings of an Environment when it moves to Lazurio
Bots. Lazurio neither installs nor starts the service by itself; `lazurio intake
setup` does.

## Running it

- `lazurio intake setup` starts the service by its settings and keeps it running
  (the user unit `lazurio-intake.service`); again after the settings changed.
  `lazurio intake off` takes the unit away and leaves settings and record.
- `lazurio intake status` says whether it runs and how its last poll went. An
  intake goes on by the settings it started with, so the status tells that first
  and says when their file changed, was switched off, broke or is gone since.
- At most one runs under an account, by a lock that goes with the process.
- It ends by itself once a newer Lazurio is installed, and the service manager
  starts that one. Lazurio Bots can be updated beside it at any time; while it is
  down, nothing is handed over and the work stays owed.
- Its record is `~/.local/state/lazurio/intake/github.json` (`whatsapp.json` for
  the other intake). A record that cannot
  be read is set aside, never written over.

### The switch from the intake inside Lazurio MausBot

Both must never handle the same event. So on its first start the service does
nothing with GitHub until Lazurio Bots answers by its contract, whether an old
record (`github-intake.json` in the bots' data folder) is there yet or not: until
then MausBot may run, and its own intake with it. Once Bots answers, the service
takes the old record over, or begins an empty one where there never was any, in
one write, and that write is the moment of the switch. Cut off before it, the next
start makes it again; after it the old file is never read. An old record that
cannot be read stops the service with the reason.

What the old intake had handed over goes on in Lazurio Bots after the move of the
data: Bots starts an interrupted run again by itself and lists it under the id it
was given, so this intake follows it as its own and hands nothing over twice. A
run Bots does not know, because it ended before, counts as an attempt and is tried
again by the rules below.

## Settings

`~/.config/lazurio/intake.env`, one `NAME=value` a line. A name nobody knows is
refused, so a typing mistake never widens what is picked up. No secret belongs
there. The intake from GitHub is off unless `LAZURIO_GITHUB_INTAKE=1`.

| Variable | Meaning |
| --- | --- |
| `LAZURIO_GITHUB_INTAKE` | `1` turns the intake on. Unset, empty, `0` or `false`: off. |
| `LAZURIO_GITHUB_INTAKE_BOT` | Required. The id, or the exact name (case-insensitive), of the bot that receives the work, normally a team leader. |
| `LAZURIO_GITHUB_INTAKE_QA_ACCOUNT_ID` | Optional positive numeric GitHub user id. Routes review work to advisory QA for that account. A different signed-in id stops polling. See Advisory QA. |
| `LAZURIO_GITHUB_INTAKE_SCOPE` | `requested` (default) or `organization`; see Triggers. |
| `LAZURIO_GITHUB_INTAKE_OWNERS` | Comma-separated owner logins. Work is taken only from their repositories, for every trigger; a request from elsewhere is answered (see Every request is answered). Unset: any owner. |
| `LAZURIO_GITHUB_INTAKE_EXCLUDE` | Comma-separated `owner/repo` patterns (`*` matches anything) left out of the `organization` scope, e.g. `acme/infra,acme/productionspace-*`. |
| `LAZURIO_GITHUB_INTAKE_INTERVAL_SECONDS` | Poll interval, default 90, bounded to 30–600, so that every request is answered in time. |
| `LAZURIO_GITHUB_INTAKE_SEARCH_GAP_SECONDS` | Pause between two GitHub searches of one poll, default 10, bounded to 0–60; see Polling. |
| `LAZURIO_GITHUB_INTAKE_ASSIGNMENTS` | `1` enables assignment handoff as the scoped completion/merge mandate. Off by default for an explicit migration; only assignments after first activation qualify. |
| `LAZURIO_GITHUB_INTAKE_DEPLOYMENTS` | Comma-separated exact `owner/repo` list whose workflow runs waiting for a deployment approval the intake reads; see Deployment approvals. Unset: none. |
| `LAZURIO_GITHUB_INTAKE_GH` | The `gh` executable; default `gh` on `PATH`. |
| `LAZURIO_GITHUB_INTAKE_REVIEW_ATTEMPTS` | Attempts per review before it is escalated, default 2, bounded to 1–5; a fault is none; see A review run without a verdict. |
| `LAZURIO_GITHUB_INTAKE_RUN_IDLE_MINUTES` | An active run with no sign of progress for this long is stopped, default 45, bounded to 15–240. |
| `LAZURIO_GITHUB_INTAKE_RUN_MAX_MINUTES` | An active run is stopped this long after it started, progress or not, default 480, bounded to 60–1440. |
| `LAZURIO_GITHUB_INTAKE_RESETTLE_MINUTES` | A pull request is judged again from GitHub at least this often, default 30, bounded to 5–1440; see Polling. |
| `LAZURIO_GITHUB_INTAKE_ESCALATE` | Optional GitHub login (a leading `@` is dropped) that the escalation comment mentions as the person responsible. |
| `LAZURIO_GITHUB_INTAKE_PERSONA` | Optional name of the persona the intake's own comments name and sign with, for example `Pablo`; at most 60 characters on one line. Unset or empty: the target bot's name. |
| `LAZURIO_GITHUB_INTAKE_INSTRUCTIONS` | Optional absolute path of a file with your own instructions for the bot, instead of the intake's; at most 20,000 characters. Not used for advisory QA. |
| `LAZURIO_WHATSAPP_INTAKE` and `LAZURIO_WHATSAPP_INTAKE_*` | The intake from WhatsApp, see `docs/intake-whatsapp.md`. |
| `LAZURIO_BOTS_DATA` | The data folder of Lazurio Bots, default `~/.openmausbot`. |
| `LAZURIO_INTAKE_ALERT` | `owner/repository@login`: where and whom a lasting fault of Lazurio Bots is told; see Watching Bots. Unset: nobody. |
| `LAZURIO_INTAKE_MIN_FREE_MB` | Room on the disk that has to stay free for the records of the intake and of Bots, default 2048, from 256 to 51200. Below it nothing is handed over (`disk_low`) and the work waits. |

An unknown value is refused with the reason.

**Start with `requested`** (Organization Admin decision, issue #5). A new
Environment keeps the default scope and reviews only pull requests that
request the account. `organization` is a later, deliberate switch: its first
poll finds every open ready pull request the account can push to and queues
a review for each, a wave of reviews and model cost. When switching, set
`LAZURIO_GITHUB_INTAKE_EXCLUDE` as well, for example
`acme/infra,acme/productionspace-*`.

**Identity.** The intake runs `gh api` as the Environment's user and has no token
of its own. Sign that user in once (`gh auth login`); every GitHub action of
the intake and of the bots is then that account's. If `gh` is missing or not
signed in, the intake reports it and does nothing until it is.

**The target bot** may be created later: until Bots knows a bot with that id or
name, the intake reports `no_target`, hands nothing over and only answers
requests. Two bots with the same name are refused; use the id then. When the
leader's name is not the persona's, set `LAZURIO_GITHUB_INTAKE_PERSONA`, so the
intake's own comments name the persona the team's reviews are signed with.

## Triggers

Every trigger needs an open pull request. Nothing starts on a draft until it is
marked ready.

### Every request is answered

Every request GitHub shows for the account is begun within 15 minutes, or its
pull request says why not and who can take it. A request is a review request
that names the account and, with assignment handoff on, an assignment by
somebody else since its activation. The searches are therefore not narrowed by
the settings; the decision is.

| The request | The one comment for it |
| --- | --- |
| From an owner outside `LAZURIO_GITHUB_INTAKE_OWNERS` | At once: not taken over here, ask another reviewer; who can change the setting. |
| On a draft | At once: it starts when the draft is marked ready, without a new request. |
| Accepted, but not begun | Once the next poll could come too late (8 minutes at the default interval): what it waits for, that it starts by itself, who has to help if a person does, and whom to ask instead. |

- It waits for earlier work on the same pull request, for its turn in Bots, for
  room in the queue or on the disk, for a pause to end, for the AI's sign-in, for
  Bots to answer, or for its bot to exist. The comment says it in the intake's
  fixed words, never in those of an error, which may name a person's files.
- While Bots does not answer, the intake still looks for requests and answers
  them, also those whose work it handed over but Bots had not begun when it last
  said so. Work that had begun is left to Bots: how it stands is unknown.
- One comment answers all requests that stand for the account; a later request
  gets its own. It is found again by its first words, so neither a restart nor a
  lost record repeats it. It never counts as a note of the team.
- A request through a team names nobody and others were asked too: on a draft, or
  from an owner left out, it gets no comment. Accepted, it is told that it waits.
- A comment GitHub refuses is tried again at least five minutes later; until
  then the status lists the pull request and the reason in `unanswered`.
- What keeps requests from being found is a fault of the poll: a search that
  GitHub cut short (`error`; what it returned is still handled), or its rate
  limit (`rate_limited`).

**Review** fires once per pull request and head SHA, and once per explicit
request (below); a new head fires again. A pull request is picked when:

1. the account is a requested reviewer (directly or through a team); or
2. the account reviewed it before (it keeps following it, so a push after
   *changes requested* is reviewed without a new request); or
3. with `LAZURIO_GITHUB_INTAKE_SCOPE=organization`, it is in a repository the
   account can push to, is not archived and does not match
   `LAZURIO_GITHUB_INTAKE_EXCLUDE`.

A review is also not handed over while the account's verdict on the head
is current and no explicit request came after it.

### Advisory QA

For an account dedicated to testing, set `LAZURIO_GITHUB_INTAKE_QA_ACCOUNT_ID`
to its verified numeric GitHub id. Leave it unset for code reviewers. Keep
the owner filter narrow. Check the pending requests before enabling it.
The existing scope applies, so switching an organization-wide intake to QA
can queue all eligible open heads. Use a dedicated test team with the QA
instructions from Steward 1.1.4. Reconcile previously imported team and
worker instructions before restarting. Instructions of your own are preserved
and must be reconciled with the managed instructions before delivery.

A reviewer request still travels over `github.review`. Its payload has
`kind: "qa"` and its delivery key starts with `qa:`. The team reads the
description and conversation for test cases and follows trusted local rules
for authorization. It tests the specified commit and posts one conversation
comment. The first line is `QA: PASS <sha>`, `QA: FAIL <sha>`,
`QA: BLOCKED <sha>` or `QA: N/A <sha>` with the full lowercase SHA.
For BLOCKED, precede that line with `<!-- lazurio-review: blocked head=<sha> -->`.
Include build, device or application, observations and evidence below, or the
reason and next owner for a blocked test. Report untested coverage explicitly.

Only the signed-in account's own report after the last head change and
latest request answers the QA run. Timestamps tied to the second leave
the order unknown and require fresh QA. Force-push event ids separate
deliveries even if the same commit comes back. The server checks attribution, header,
freshness and supporting text. The team verifies the evidence. All four
outcomes stop retries. A later request reopens testing. Missing reports use
the retry budget. QA cannot satisfy an approval, authorize publication or
change assignment or deployment permissions. Assignment alone waits for
independent code approval and posts a notice. A separate QA request can
still run while the assignment waits. To roll back, pause the intake
before removing the setting and verify the account's role before resuming.

### Verdicts and explicit requests

- **A verdict is current** when the account's last `APPROVED` or
  `CHANGES_REQUESTED` (a later `DISMISSED` withdraws it) has `commit_id`
  equal to the head **and** its `submitted_at` is later than the head's last
  change. GitHub carries an `APPROVED` onto a new head whose diff did not
  change, a base merge or a content-identical rebase, and keeps the old
  `submitted_at`; such a record is no verdict on the new head. The head's last
  change is the later of its committer date (`GET repos/{repo}/commits/{sha}`)
  and the latest `head_ref_force_pushed` issue event, which GitHub timestamps
  itself, so a committer date set back does not hide a rebase. An unknown
  date counts as a change after every verdict.
- **An explicit request** is the latest `review_requested` issue event naming
  the account (`requested_reviewer`), not followed by a
  `review_request_removed`, while the pull request still lists the account in
  `requested_reviewers`. Its event id is its identity. When it is newer than
  the current verdict (one-second resolution: a request in the verdict's
  second does not count), the intake queues one re-review of the exact current
  head with `reason: review_rerequested`, also on an unchanged head. A comment,
  even the author's answer, is not a request. A request through a team names
  no account; it is handled as before, once per head.
- **Identity.** A review answering a request is keyed
  `review:<repo>#<n>@<head>~request:<event id>`; one without a request keeps
  `review:<repo>#<n>@<head>`. The key is the id Bots gets, so repeated
  polls, a restart or a lost state file never queue a request twice (the
  receipt in Bots answers `duplicate`), and a new request never meets the
  receipt of an earlier delivery of the same head. A request is answered only
  by a delivery with its own key: a delivery for another request never covers
  it, even within the same second. Each review record names its `obligation`
  (`head` or `request`). A head-only record without one was written before
  requests had keys; it answers a request only when recorded at least 60
  seconds after the request's GitHub time, because that time has one-second
  resolution and the Environment's clock may differ from GitHub's. Closer than
  that, the request is delivered, at the cost of at most one more review after
  an upgrade. A current verdict is recorded once as `already_reviewed` under
  the obligation of the pull request's latest review record on that head (a
  re-requested review's `~request:` key, for example), else under the head's
  key, so the delivery it answers no longer counts as owed (`oldestOwed`) and
  the pull request settles.
- **Safety.** While a native run of the pull request is queued, running or
  waiting, nothing new is queued for it; a moved head or a newer request is
  delivered once that work ends. The intake finds that run through its own
  records, and also among the source's work in Bots by
  the run's delivery id, so a lost state file does not start a concurrent
  review. A run whose delivery id names no pull request (a key longer than 200
  characters is hashed) counts as work on every pull request until it ends. A
  run holds its pull request until the work it handed out has ended too, and
  one past its limits is stopped with that work (see A review run without a
  verdict). A request removed while its run waits leaves
  the run to finish and queues nothing more; a delivered review whose native
  run ended without a current verdict is tried again, and only its last
  attempt reports `needs_recovery`. A later request is the requester's
  explicit retry and gets its own delivery and its own attempts.
- **Bounds.** Requests and force pushes come from the first 1 000 issue
  events; on a longer history a newer request is not seen and the head's own
  rule applies.

Every outcome of a request is in the status's `recent` list with
`requestEventId` and the requester. Telling the requester on the pull request
which state their request is in (queued, in progress, the verdict, or why it
waits) belongs to the intake's existing reply on the pull request
(Lazurio/OpenMausBot#82), not to a second channel.

**The account's own pull requests are never reviewed by it.** The intake
records them as `needs_human_approval` (in the status and the log) and starts
no bot turn: a person approves them.

**Assignment handoff**, enabled by `LAZURIO_GITHUB_INTAKE_ASSIGNMENTS=1`,
queues one completion task for a current assignment from a live repository
writer. It needs the immutable GitHub assignment event, actor and recipient
IDs, matching live writer identity, and the signed-in recipient. The REST issue-events
reader takes the initiating actor from `assigner`, never the endpoint’s `actor`
(which may be the recipient). Missing `assigner` fails closed; timeline events
are a different projection. Self-assignment
is not a mandate. No `/lazurio publish` comment is required: the assignee owns
bounded repairs, verification and permitted merge, or an explicit transfer to
the next authorized assignee. Review requests alone remain review-only.

First activation persists `assignmentActivatedAt` in the existing intake
state. Historical assignments do not silently become publication consent;
reassign those PRs explicitly. Restart preserves that boundary and the event
receipt. Drafts wait for Ready. A removed/replaced assignment revokes its
handoff. Before merging the worker must recheck the current assignment event,
immutable identities, live rights and current-head repository gates. Owner-only
merge rules still apply; Free repositories use the same process agreement.

An assignment is not authority for separate releases, infrastructure applies,
repository settings or credentials. The shipped team explains these bounds.

A qualifying assignment hands over one head at a time, review first. The
completion task goes out only when the current head has an independent
approval: a current APPROVED of this exact head (submitted after the head
last changed) from this account, or from another account than the author's
of GitHub type User (never a bot; an unknown type fails closed) with live
write, maintain or admin. GitHub type User does not prove a person. A request for changes stands across commits
until its reviewer approves or it is dismissed, so any reviewer's latest
APPROVED or CHANGES_REQUESTED on any commit being a request for changes
blocks the completion. Without one, the
pull request gets the ordinary review of that head (`reason:
"assignment_review"` when no request or earlier review asked for it), and
after a positive verdict the completion follows from the same assignment
event. After a request for changes nothing is handed over until a new head.
A new head after a completion means a review of that head and then its own
completion; the handoff is keyed by the assignment event and the head, and a
handoff recorded by its event alone covers the head it names. The account's
own pull request is never reviewed or completed by it: assigned to it, it
gets one comment per head that a person reviews and merges it. GitHub cannot
show that an approver is a person (automation accounts are type User too),
so no approval of it starts a completion. A completion task never approves.

The same assignment and head are not automatically replayed: if the native
run ends while the PR remains open and assigned, the status shows
`needs_recovery` and the pull request gets one comment for that head that
says so and how to hand it over again. An assignment the intake refuses (no
verifiable event, older than activation, self-assigned, or from someone
without live write) gets one comment per assignment event with the reason.
Both comments go only to an open, ready pull request on which the account
is still an assignee. Check native workers and the actual PR before a new
handoff. In-flight delegated work must not be duplicated.

**Legacy publication comments** remain compatible. This path fires once per
instruction comment when all of these hold:

- the pull request is assigned to the account;
- a comment on the pull request (its conversation, not a review comment)
  contains the line **`/lazurio publish`**: exactly that, on a line of its
  own, not quoted and not in a code block (CommonMark: a fence closes only with
  the same character at least as long, and a line indented four spaces or a
  tab is code);
- the comment's author has the `write`, `maintain` or `admin` role on the
  repository and is not the account itself;
- the comment was written after the latest assignment to the account; GitHub
  timestamps have one-second resolution, so a comment in the same second as
  the assignment does not count. The latest assignment comes only from the
  complete event history: a pull request with more than 1 000 issue events
  fails closed (`error`) instead of trusting an older assignment.

An instruction waits while a review, another publication or anything they handed
on still works on the pull request, so instructions are carried out one by one.
With assignment handoff disabled, assignment alone does not publish. An instruction that fails a check is
recorded as `ignored` with the reason and is never retried; the person asks
again with a new comment. The bot still checks approvals and required checks
before it merges (see the Steward team).

### Deployment approvals

Lazurio decision 0218 (addendum of 2026-11-01) has three handoffs between
agents: a review request, an assignment, and being a required reviewer of the
GitHub Environment where a production step waits. The third is how Pablo
approves the releases of Lazurio lines. With `LAZURIO_GITHUB_INTAKE_DEPLOYMENTS`
set, each poll reads those repositories' runs that wait for a deployment
(`GET repos/{repo}/actions/runs?status=waiting`, then
`.../runs/{id}/pending_deployments`).

- **Which.** Each attempt of a waiting run where GitHub lets the account
  approve at least one environment (`current_user_can_approve`) is handed
  over once with every such environment, keyed
  `deployment:<repo>:<run id>:<attempt>` through the intake key and the
  receipt in Bots. Repeated polls, a restart or a lost state file
  never deliver it twice; a rerun is a new attempt and a new decision.
- **With the facts it is checked against.** Before handing an attempt over
  the intake reads the repository's default branch and its tip, every job of
  the attempt (`actions/runs/{id}/attempts/{n}/jobs`) and the log of the job
  named **Verify source and version**, the job of every Lazurio release
  workflow that checks the dispatch inputs before anything is built. From
  that log it takes the environment GitHub Actions prints for the job's first
  `run` step: the workflow's `env`, where a Lazurio release workflow puts its
  inputs (`VERSION`, `SOURCE_SHA`, `UPSTREAM_TAG`, `UPSTREAM_SHA`). Script
  lines are printed in colour, so only the plain `env:` block counts. When
  one of these reads fails, nothing is handed over in that poll and the next
  poll tries again, so the team never gets an attempt without its facts. A
  verify job that is missing or not finished is handed over as such
  (`verify_job: null`, or `logged_env: null`). Logs are read with
  `gh api --allow-escape-sequences`, or without that flag on a `gh` that
  doesn't know it.
- **Decision.** The intake decides nothing and never dispatches, reruns,
  approves or cancels a run. The team approves or rejects with `gh`, with a
  comment that starts with the attempt's `decision_comment_prefix`
  (`Run <id> attempt <n>:`). GitHub's review history of a run
  (`actions/runs/{id}/approvals`) names neither the attempt nor a time, and
  this prefix is how the intake tells the attempts' decisions apart.
- **Outcome.** Once a handed-over attempt no longer waits, in a poll that
  read its repository completely, the intake records how it ended:
  `approved` or `rejected` with the reviewer and the comment of the review
  that starts with its prefix, otherwise `ended` (cancelled, failed, or
  decided without the prefix). The status counts the attempts by their
  latest outcome (`deployments`).
- **Drops out.** A run that no longer waits (approved, rejected or cancelled
  by anyone) drops out with no recovery noise, after its outcome is recorded.
- **Recovery.** A handed-over approval whose native run ended while the
  deployment still waits reports `needs_recovery`; nothing is handed over
  again on its own.
- **Every page, every repository.** Waiting runs are read page by page, up
  to 1 000 per repository. Past that, or when a later page can't be read,
  the runs already read are still handed over, and the rest is reported as
  an `error` rather than skipped. A failed pull request search doesn't stop
  the deployments being read: they are handed over, the poll ends in `error`
  and backs off as before, and what earlier polls settled stays settled. A
  repository or run that can't be read (403, 404, a server error) is an
  `error` too, and every other approval of the poll is still handed over. A
  failed lookup of the commit's pull request hands the approval over without
  `pull_request`.
- **Bounds.** The intake only hands the approval over. The team decides it
  with `gh`, according to the instructions and its standing
  mandate, which names the release workflows it may approve and the account
  expected to dispatch them. The instructions approve only when all of these
  hold: the workflow is an allowed release workflow dispatched by
  `workflow_dispatch`; the expected account dispatched it; the ref is the
  default branch and `head_sha` its tip; every finished job succeeded and
  none still runs; and the logged inputs equal the newest
  `Release dispatch request:` comment of that account on an issue of the same
  repository, written before the run, with the exact `gh workflow run`
  command. Inputs that differ, a commit that is not the tip, or a failed job
  are rejected with the reason. An unknown workflow, another dispatcher, a
  missing request or missing facts leave the run waiting, and the team says
  why on the request issue, or on the head commit when there is none.
  Without a mandate it approves nothing. A repository outside this list is
  never read, so approvals there wait for their people.

  | Case | Expected |
  | --- | --- |
  | Waiting run, inputs match the request | Approved once; the publish job runs. |
  | Inputs differ from the request | Rejected with the difference; nothing published. |
  | `head_sha` not the tip of the default branch | Rejected. |
  | Unknown workflow, or a dispatcher other than the expected one | Left waiting, with a comment. |
  | Rerun of the same run (attempt 2) | A new decision for that attempt. |

## What the bot receives

The intake opens one source in Bots, which people see in Automations as
`Lazurio: github`, and hands each event over through it under a lasting id: the
same queue behind a busy bot, the pending limit (6), the bot's instructions and
the event, marked as untrusted data:

```json
{
  "source": "lazurio-github-intake",
  "kind": "review",
  "reason": "review_requested",
  "account": "henry-bot",
  "repository": "acme/app",
  "number": 42,
  "url": "https://github.com/acme/app/pull/42",
  "head_sha": "…",
  "base_ref": "main",
  "title": "…",
  "author": "alice",
  "requester": "alice"
}
```

`reason` is `review_requested`, `review_rerequested`, `reviewed_before`,
`assignment_review`, `organization_scope`, `publish_instruction` or
`assignment_handoff`. A review
that answers an explicit request carries
`request: {event_id, requester, created_at}`, and one on a head where the
account has a verdict carries
`last_verdict: {state, submitted_at, after_head_change}`. A later attempt of a
review carries `attempt: {number, of}` and `previous_attempt: {attempt,
run_id, status, category, finished_at, error, report, progress_comment}`
(see A review run without a verdict). `assignment_handoff` carries
`assignment: {event_id, actor, actor_id, assignee, assignee_id, created_at}`. `requester` is the request's actor for an explicit request, otherwise the pull request's author for a review
and the instruction's author for a publication, which also carries
`instruction: {comment_id, url, author, created_at, marker}`. The event name
is `github.review`, `github.publish` or `github.deployment`.

A deployment event has `kind: "deployment"`, `reason: "deployment_review"`,
`run: {id, attempt, url, head_sha, workflow, workflow_path, head_branch,
event, created_at, started_by, started_by_id}`, `environments: [{id, name}]`,
`decision_comment_prefix`, `default_branch: {name, tip_sha}`,
`jobs: [{name, status, conclusion}]`, `verify_job: {name, id, url,
conclusion, logged_env}` (or `null`) and, when the commit belongs to a pull
request, `pull_request: {number, url}`. Its record's `number` is the workflow
run id.

Pausing the source in Automations prevents new delivery and **cancels queued
runs**. A full queue defers not-yet-accepted work; the intake
tries once per poll, not once per pull request. Accepted delivery is not
completion. The intake reads how each run stands even when GitHub's
`updated_at` did not change. If a coordinator ended or disappeared without a
current-head GitHub verdict, a review is tried again (below); an assignment
handoff or a deployment approval reports `needs_recovery` with the PR, run and
next action. Nothing is handed over again while work may still have delegated
workers. A late worker verdict resolves the status without another review.
Publication recovery remains distinct: verify the current assignment and PR,
never retry a publication as a review or erase deduplication receipts.

### Results

A run ends with one result. Each of them completes the work: it is not tried
again, and the status shows in `waiting` on whom the pull request waits since
when.

| Kind | What GitHub must show | Next |
| --- | --- | --- |
| `approved`, `changes-requested` | The account's current verdict on the head. It needs no claim. | Who the change is assigned to, else its author; the author. |
| `commented` | A finished review of the head submitted as a comment, by this run. | Who it mentions. |
| `handed-over` | A comment of this run that names the full head. | Who it mentions. |
| `blocked` | This run's blocked comment (below), not a retryable one. | Who it mentions. |

- The bot names the result in the last line of its work, `LAZURIO-RESULT <kind>
  <https address>` (`lazurio/work.md` in Lazurio/lazurio-bots). That is a claim.
  The intake reads the review or comment the address names, on this pull request,
  by this account, from this run. A review or comment is the run's own only when
  its id is above the highest one there when the run was handed over
  (`reviewsFloor`, `notesFloor`), never by its time. Both are read anew as the last
  step before the handover, after every wait for other work.
- **The last three need a name:** a mention, outside code and quotes, of the
  author, an assignee, a requested reviewer or somebody with write access. A
  comment that leaves open who is next is no result, whatever it is called. The
  run then counts as one without a verdict; the next attempt's
  `previous_attempt` carries the claim as `unconfirmed_result`.
- A result answers the request that began the run. A new request, or a new head,
  starts a new review.
- When a person it waits on reviews the head, `waiting` moves on by that verdict.
  A review nobody could finish waits as `needs-person` on
  `LAZURIO_GITHUB_INTAKE_ESCALATE`. New work on the pull request clears it.
- An assignment's completion may end with `handed-over` or `blocked` the same
  way. Advisory QA and deployments have their own outcomes and no such result.
- Instructions of your own replace the intake's, so they must ask for the line.

### A review run without a verdict

A review request must not stall. Every review run ends with a result (see
Results), and the instructions say so: a GitHub verdict (`APPROVED`,
`CHANGES_REQUESTED`, or a review that leaves the approval to an Owner, below)
on the head, or a pull request comment of its own by the
account whose first line is `<!-- lazurio-review: blocked head=<head sha> -->`,
followed by a sentence: why it is blocked and what is needed from whom. Every
run that ends blocked posts that comment itself, even when an earlier run
already posted one on the same head, because only the current attempt's
comment counts (Blocked ends it, below). Any other ending, a comment like
"review not finished" included, is a run without a verdict.

- **Left to an Owner.** Some repositories let this account review a change but
  not approve it: a change of its own team or procedures, a CODEOWNERS path
  that needs an Owner. A finished review with nothing blocking then ends as a
  `COMMENTED` review whose first line is
  `<!-- lazurio-review: owner-approval head=<head sha> -->`, followed by one
  sentence: reviewed, no blocking defect found, waiting for an Owner's
  approval, with a mention only of the Owner whose review is requested. The
  intake takes it as the verdict of that head: no further attempt, no
  `needs_recovery`, no comment of its own. It counts only from the account (by
  id), recorded on the exact head after the head last changed, with that head
  in the marker and a report below it; free text, another account's review or
  a conversation comment never count, so a run that failed is still tried
  again and reported. It is never an approval: a completion still waits for an
  `APPROVED`, and branch rules see a plain comment. The Owner's approval of
  that head starts no review; a new head or a new request does, as after any
  verdict.
- **Tried again.** When a run ends without a current-head verdict and the
  pull request still owes that review (the same head and request), the intake
  hands it over again under the key `<key>~attempt:<n>`, so the
  receipt is fresh, up to `LAZURIO_GITHUB_INTAKE_REVIEW_ATTEMPTS`
  attempts in all. Attempt n goes out no earlier than (n−1) × 10 minutes after
  the previous attempt ended (its run's `finishedAt`, else `createdAt`, else
  the delivery); until then the poll only waits. Every attempt is an intake
  record and a delivery like the first, so a restart or a lost state
  file never starts one twice. A verdict between attempts ends them, and a new
  head or a new request starts again at the first attempt.
- **Continued, not restarted.** A later attempt's event carries
  `previous_attempt`: the run's id, `status`, a fixed `category`, when it
  ended, its `error`, the first 1 500 characters of its last reply (`report`)
  and `progress_comment`, the account's latest comment or review body on the
  pull request since the head was first handed over (its `url`, `created_at`
  and first 1 500 characters). The instructions tell the team to read both
  first, fix the cause in its Environment (for example a fast-forward-only
  update of a clean checkout that is only behind), not to review again what
  the progress note says is done, and to end with a verdict or the blocked
  comment. They also tell it to take the scope the pull request states and to
  split a large diff by groups of files across the team. The intake reads the
  conversation (`issues/{n}/comments?since=…`) once per ended run, the last
  attempt included, so its blocked comment is named too.
- **A new request continues too.** A new review request on a head whose last
  run ended without a verdict starts at the first attempt and carries
  `previous_attempt` in the same form, so a repeated request does not throw
  finished work away. After a verdict, or on a new head, there is none.
- **Temporary blockers continue.** While required checks run, the team continues independent review and then waits at most ten minutes for them. If checks remain pending, or a tool still fails for now, its own blocked comment puts `<!-- lazurio-review: retryable head=<head sha> -->` on the second line. Only that exact marker for the current head permits the next attempt after the normal backoff, up to the configured limit. The previous blocked note carries the remaining work into the next attempt. A review the team merely has not finished is no such blocker: it goes on in the same run until the verdict. Failed checks are not pending checks. Missing rights, inaccessible source material, conflicts of independence and human decisions never use this marker. Older blocked comments without it still escalate immediately; renew the GitHub review request after resolving their cause.
- **Other blockers end it.** A blocked comment without the retryable second line for this head, posted by the
  attempt itself, means the cause is one a retry does not fix: the intake
  escalates at once, with no backoff and no further attempt. Which comment
  the attempt posted is decided by comment id, not by time: right before it
  hands an attempt over (the first and every later one), the intake reads the
  repository's newest issue comments
  (`issues/comments?sort=created&direction=desc&per_page=10`) and records the
  highest id as the attempt's `notesFloor`. GitHub's comment ids only grow and
  no earlier run of the pull request is active at that moment, so only an
  issue comment above the floor is the attempt's own, however close in time
  an earlier run's or request's blocked comment was. Review bodies never count
  as blocked (they still count as progress). When the floor cannot be read,
  nothing is handed over in that poll and a later poll tries again. An attempt
  recorded before floors keeps the earlier rule: a blocked comment counts
  when posted at most a minute before its delivery. A blocked comment for
  another head never counts. After a lost state file, an attempt the
  receipt answers as a duplicate gets the floor of that poll, so a blocked
  comment its run posted earlier is not seen and the review is tried again
  instead of escalating.
- **A run holds its pull request until all its work has ended.** A run is
  ended for the intake only when the run itself has ended and no work its
  conversation handed out since it started is live, at any depth: the
  coordinator's `job` lists that whole tree, also a teammate left running
  after the conversation's own node was settled (a routine's stop settles it
  and leaves a teammate mid-turn running, so `outstandingFor` no longer shows
  that teammate). Until then the run counts as waiting: no retry, no review of
  a new head and no `needs_recovery`, so nothing starts beside a teammate that
  may still post to the pull request. A lead that ended its turn while its
  teammates still review is not judged as without a verdict yet.
- **Hung runs end, with all their work.** A review, handoff or approval run
  the intake handed over is stopped when it has shown no sign of progress for
  `LAZURIO_GITHUB_INTAKE_RUN_IDLE_MINUTES`, or has been active (or held by live
  work) for `LAZURIO_GITHUB_INTAKE_RUN_MAX_MINUTES` since it started. The intake
  asks Bots to end the run and everything it handed on. Asked for is not done:
  until a later poll reads that all of it has ended, the run keeps holding the
  pull request and is asked to stop again. A stop that did not get through makes
  the poll an `error`; the log names each stopped run once. Progress is the latest runtime event in the run's
  conversation or in any thread of its tree, and the tree's own activity in
  the coordinator. Runtime events live in memory (the 10 000 threads heard
  from most recently), so a known signal counts no earlier than the intake's
  own start. When no signal is known (after a restart, or once a thread's
  events are forgotten and the tree has no activity of its own), only the
  hard cap stops a run. A long review that keeps working is never stopped
  before the hard cap; a run that waits for a person's answer is not idle, so
  only the cap stops it. The same holds when any work in its tree waits on a
  person (a teammate in `needs_input`, a question card), also after the lead
  itself ended or was stopped: the pull request stays held until the answer
  comes or the cap. A stopped handoff or approval reports
  `needs_recovery` as before; only reviews are tried again.
- **A fault is no attempt.** When a run ends because the bots' server stopped or
  lost it (`server`), the AI did not answer (`model`), reached its limit
  (`limit`) or is signed out (`sign-in`), or the run could not start
  (`not-started`), nothing was tried. Such a run is listed as `fault-…` and does
  not count towards the attempts. Once it has ended and no verdict is on GitHub,
  the review is handed over again 5, 10, 20, 40 and then always 60 minutes after
  the last fault in a row. While Bots says that the bot's AI is signed out, nothing
  at all is handed over (`ai_signed_out`), and the work goes on once somebody
  signed in. A fault that lasts longer than an hour is told on the pull request
  once for that head, in fixed words, with its run and whom to ask; the review
  stays on its way. The intake remembers how every run ended, so a
  fault counts for none and the comment tells each end also after Bots forgot
  the runs. The team's own blocked comment goes before it.
- **Escalated once.** After the last attempt, or a blocked comment, the pull
  request reports `needs_recovery` and hears it once (below).

**The pull request hears it.** When a review ends without a current-head
verdict after its last attempt, the intake posts one conversation comment on
the pull request as the account, signed with the persona's name like the
team's reviews (`— Henry`): `LAZURIO_GITHUB_INTAKE_PERSONA`, else the target
bot's name. It names the head, how many attempts ran and how each ended, in
fixed words only (`no-verdict`, `fault-…`, `failed`, `cancelled`, `no-progress`,
`time-limit`, `receipt-missing`, `blocked`, `ended`; never a run's own text,
paths or values, since the repository may be public), links the attempt's
blocked comment when there is one (`What blocks it:`), and says what the
author can do: push a new head, or ask the person responsible for the persona
to start the review again, mentioning `LAZURIO_GITHUB_INTAKE_ESCALATE` when it is
set. When the last attempt ended `no-verdict` and an earlier run's blocked
comment by the account is on this head (any comment id, from the notes the
intake already read), the comment also links the latest one
(`Earlier blocked comment on this head:`), so a person sees it. That line is
information only: the categories, the attempts and the escalation stay as
they are. There is one
comment per head: a `notified` record keyed
`recovery-notice:<repo>#<n>@<head>` in the intake state keeps later polls and
restarts from repeating it. Without that record (pruned after 180 days or
10 000 records, or the state file lost), the intake reads the pull request's
conversation first and takes the account's own earlier comment for that head
as the notice instead of posting another. A conversation of 1 000 comments or
more cannot be read completely, so there the intake posts nothing (it fails
closed, as on a long assignment history) and the pull request stays
`needs_recovery`. A comment GitHub refuses (a rate limit, a missing
permission) changes nothing else: the pull request stays `needs_recovery`,
the other pull requests are handled as before, and a later poll posts the
comment. A rate limit there also makes the poll `rate_limited` and the next
poll waits for it, like any other refused call. An assignment handoff that ends without a result gets its own comment (see Assignment handoff).

## Polling, limits and state

- A pull request is judged from GitHub again when its `updated_at` or its
  roles changed, when this version of the intake judges differently from the
  one that settled it (the version is part of what is stored), and at least
  every `LAZURIO_GITHUB_INTAKE_RESETTLE_MINUTES` regardless. The records stay the
  ledger, so judging again never hands anything over twice.
- One poll at a time, every interval, spread by a random ±20 % so two
  intakes under one account do not ask in the same second. The interval
  runs from the end of a poll.
- The searches go through GraphQL (`gh api graphql`, `search(type: ISSUE)`)
  and ask only for the number, repository and `updatedAt` of each pull
  request: a page of 100 is a few kB at a cost of 1 point, where a REST
  search page carries every issue object (700–780 kB for a busy reviewer),
  and runs of those GitHub refused with a secondary rate limit. They page
  through `pageInfo` up to GitHub's 1,000 results per query; a query that
  found more is cut off, which the poll logs and reports as an `error`. A
  refused GraphQL search ends the poll
  `rate_limited` with the same wait as any refused call.
- The searches of one poll (every page of every query) run at least
  `LAZURIO_GITHUB_INTAKE_SEARCH_GAP_SECONDS` apart, measured from the end of
  the previous search, plus up to 20 %. An idle poll with three single-page
  searches therefore takes about 20–25 s, and each further page or
  `organization` owner adds 10–12 s. Waiting deployments are read beside
  the searches, not after them.
- Every `gh api` call asks for the response headers (`--include`). When
  GitHub refuses a call with a rate limit and states how long to wait
  (`retry-after`, or `x-ratelimit-reset` with `x-ratelimit-remaining: 0`,
  measured by the response's `date`), the next poll waits exactly that, up to
  an hour, plus up to 20 % of the interval. When it states nothing, or GitHub
  cannot be asked at all, the wait doubles from twice the interval, at least
  a minute and at most 5 minutes, shortened by up to 20 %
  ([GitHub: exceeding the rate limit](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit)).
  A good poll returns to the interval. Every poll sets the timer to the wait
  it chose, a manual one too. A single pull
  request that fails is retried next poll without slowing the rest.
- At most four `gh` calls run at once.
- An idle poll asks GitHub who the account is and runs three searches (plus
  one per owner in the `organization` scope; the list of pushable
  repositories is refreshed every 15 minutes). Details of a pull request are
  fetched only when it is judged again (above). A
  review decision reads the pull request's reviews; its issue events only
  while the account is requested or has a verdict on the head, and the head
  commit only for such a verdict. Handing a review attempt over adds one read
  of the repository's newest issue comments (the floor above).
- State lives in the record named above (mode 0600): the handled keys
  with their outcome. It is restart-safe. If it is lost,
  Bots still knows each id until seven days after its work ended, and an
  existing verdict on the head stops a repeated review. While Bots does not run
  or a backup owns its data, nothing is handed over, the state says
  `bots_unreachable` and the waits grow, to five minutes at most; the work stays
  owed and requests are answered.

## Watching Bots

Bots that hang or stop tell nobody. The intake watches them from outside, every
30 seconds and apart from its polls: a real request of the contract, and the
oldest work they took and have not begun. All of it, finding Bots included, has to
be answered within 10 seconds. It never starts, stops or restarts them.

- **Two faults:** no answer, and work that waits for its beginning longer than
  30 minutes. Work Bots starts again by itself at a later time does not count.
- **After two minutes** a fault is on the disk (`watch.json` beside the record)
  and `lazurio intake status` shows it, and so do Settings → Environment in Chat
  (`GET /api/bots`), which say nothing of Bots where nobody watches them. It is over once nothing was wrong for two
  minutes, so an answer now and then is no recovery. The last 20 are kept.
- **After ten minutes** one person is told, by `LAZURIO_INTAKE_ALERT`: an issue
  assigned to them in that repository. A later fault, and the end of each, is a
  comment there as long as the issue is open; nobody but a person closes it. A
  fault that lasted as long and was over before anybody could be told is told
  afterwards. The issue is
  found again by its marker, so neither a restart nor a lost file opens a second.
- **Not told:** the repository is public, asked before every write, since the issue
  names the Environment;
  the person is the intake's own account, which GitHub tells nothing of its own
  issues; or GitHub refuses. The reason stands in the status, also for a fault that is over,
  until it is told; it is tried again every five minutes.
- The watch begins with the intake, also where Bots never answered yet. Before the
  switch it leaves Lazurio MausBot alone, which it knows by the
  handover's port and the address of the intake inside it; any other answer that is not the contract's is a fault.
  The status then says so and claims no answer of Bots; what is still owed to a
  person is told all the same. It does not watch the intake itself: that is the service manager's and the
  status's.

## Status

`GithubIntake.status()` gives the state (`ok`,
`gh_missing`, `gh_signed_out`, `no_target`, `bots_unreachable`, `ai_signed_out`, `disk_low`, `paused`, `queue_full`,
`rate_limited`, `needs_recovery`, `error`), the account, the target bot,
`persona` (the name the intake's own comments name and sign with), the
configuration, `lastPollAt`, `lastSuccessAt`, `nextPollInMs` (the wait chosen
after the last poll), `lastError`, `lastRateLimit` (the latest refusal for a
rate limit: the call without its query, the HTTP status, `retryAfter`,
`resource`, `remaining`, `reset` and `date` as GitHub sent them, when, and
`waitMs`; it stays after good polls),
`needsRecovery` (how many open pull requests are in `needs_recovery`, as of
the last poll that read them), `unanswered` (why a request on an
`owner/repo#n` could not be answered), `waiting` (on whom each open
`owner/repo#n` the account has dealt with waits: `kind`, `on`, `url` and
`since`), `attempts` (the review attempts that ran for
each `owner/repo#n` among them), `oldestOwed` (minutes since the oldest
review still owed among the open pull requests was first handed over, as of
the last poll, or `null`; a diagnostic, counts only), `deployments` (the run attempts handed over
for a deployment approval, counted by their latest outcome) and the 50 most
recent outcomes (`delivered`, `duplicate`, `already_reviewed`,
`needs_human_approval`, `needs_recovery`, `concluded` (a result other than a
verdict), `notified`, `ignored`, and for a
deployment `approved`, `rejected` or `ended`); a review that answers an explicit request names its
`requestEventId`. `lastError` names every problem of the poll, so a recovery
doesn't hide a read failure beside it. Status also exposes
`assignmentHandoff` and its persisted `assignmentActivatedAt`. The log carries `[github-intake]` lines for changes of
state, deliveries, own pull requests, ignored instructions and recovery comments,
posted or refused.

## Security notes

- **Bots trusts this computer.** A request from it without a proxy is its owner,
  so the intake needs no sign-in, like any process of the Environment's user. It
  asks only the server that wrote its address into its data folder and still runs.
- **GitHub content is untrusted.** Titles, names and comments reach the bot
  only inside the untrusted block, and the instructions tell it to
  treat them as data. The intake itself acts only on GitHub facts (review
  requests, assignees, repository roles, SHAs), never on free text, except
  for the exact publish marker from a writer.
- **The account's rights are the limit.** The intake adds no permission: a
  bot can only do what the signed-in account may do on GitHub. Give the
  account write only where it should review and publish; branch rules stay
  the enforcement, the team's standing instructions the process.
- **Approval levels.** Unattended bots run with their own approval level;
  the intake changes none. Steward teams run on Full access without a
  sandbox (Organization Admin decision of 2026-10-01, issue #3): the
  Environment, one Machine with one operator, is the boundary. Full is
  the default for new and imported bots, so nothing needs to
  be set. Every intake delivery opens a new conversation, which starts at the
  bot's level, and the leader's delegated work runs Full too. Questions and
  missing credentials still wait for the operator.


## Verification

`tests/intake/github-intake.test.ts` came with the intake: GitHub-shaped events,
identities, live roles, requests, assignments, late verdicts, attempts and
their escalation, deployments, limits of GitHub, restarts and lost state, with a
stand-in for Bots that keeps the contract. What belonged to the bots' server
(stopping a tree of handed-on work, the source itself) is tested in
Lazurio/lazurio-bots. `tests/intake/bots.test.ts` holds the HTTP side.

These fixtures do not claim that a real GitHub merge or deployment occurred;
that evidence belongs to each commissioned Environment.
