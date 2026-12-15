# Finding the right context in the Lazurio Folder

`src/folder/render.ts` supplies the short rules for both languages.
`src/folder/manual.ts` shares the routing rule and supplies procedures.
The generated Folder points to each Organization's own instructions.
It supplies no business dictionary, access grant or new connection.

## Before the first lookup

1. Use the request, conversation and verified assignments to choose the scope.
   If more than one scope or destination fits, clarify it before checking
   access or reading personal or Organization data. Do not reconfirm a verified target.
2. For personal context in a Personal Environment, start with the Brain.
   Store only a link to Organization work there. For personal modules,
   including on a local computer, verify rights and one private Personalspace
   checkout against the live GitHub account and any binding. Check
   `workspace/<id>/lazurio.module.json`, matching ID and containment without
   symlinks. Use a catalog only with independent proof of isolation. A
   Personalspace filter can still load the shared catalog. Apply the module
   rules before comparing accessible candidates. Ask on ambiguity and
   require a complete check before treating a module as absent.
3. Only Organization work requires a network target. Resolve ambiguity
   before calling `lazurio organization target <id> --json`.
   For a recorded assignment, copy the full network ID after `ssh` in
   `AGENTS.md`. The Personal route chapter gives the exact command for
   each distinct ID from `assignedEnvironments`. Other peers stay in the
   network inventory without target commands. For a managed assignment
   without a recorded peer, take the exact ID from the matching managed
   `Host` entry. Never substitute a node, host, login, Organization name
   or T3 `environmentId`.
   Neither a recorded assignment nor an SSH alias proves current access.
   Require a fresh successful lookup for the selected ID. Use the returned
   `environmentId` for the existing T3 Code link.
   A successful target check does not verify the recipient's version.
   Match the existing link before sending. Only a proven transport failure
   after success allows managed SSH, and only after independently checking
   the same assignment, target, pinned key and rights. A missing link,
   `unavailable` or a refusal alone never justifies switching transports.
   Never pair or solicit Organization records in personal chat.
4. Include the destination condition from the Personal route manual in
   every brief, including SSH. Before searching in Work, require
   `lazurio organization instructions <id> --json` to succeed there
   with the same full network ID. Apply the returned rules there and follow the procedure they
   specify before selecting material. Unsupported versions, conflicts,
   refusals and uncertainty stop that step even on older recipients.
   Explain the gap without browsing neighboring directories or catalogs.
   The recipient must enforce this condition. Transport cannot enforce it.
5. Along with that condition send only the ID, verified Organization, task, limits
   and required result or proof. Keep personal files, Brain content and
   credentials private. Return only the needed result, safe verifiable
   evidence and decisions for the user in the same conversation. Keep
   records in their owning Organization.

## Inside the target

Answer general questions without looking up an Organization. For work
or local advice, check the task, handoff or conversation against verified
assignments. Do not ask again for a verified target. An explicit question
about procedures in this Work Environment calls for the rules of its
named Organization only, after verifying the assignment and access rights.
This identifies a policy source without choosing an Organization for a
specific task or granting access to other data.

Neither a single folder, Owner, Team, slug, general manual nor a matching
title establishes the target. Where it is absent or ambiguous, ask for
the Organization name or a link to the affected work before checking
access or reading any personal or Organization data. Do not search candidates. Continue
independent work. In signed-in Work and Sensitive profiles, the root
links directly to “Verify the destination” in `manual/this-machine.md`.
Read only that section for entry. Even advice on an existing change
requires the local rules and their linked procedure before consulting
the general work manual. Cite the local basis or explain the gap.

For direct work on the signed-in Work route without a handed-off ID,
filter the successful output of
`lazurio machine inspect` locally without printing or logging the handover.
In `context.machine` remove the exact suffix `-<name>` from `id` using the
entire declared `name`. The remainder must be a nonempty zone. Emit only
`<name>.<zone>`. Both fields can contain hyphens. Never split on a hyphen
or substitute the Owner, Organization key, login or node name. Stop on
missing or conflicting evidence. This supplies a selector only. When using
the instructions command, the destination rechecks the managed binding
with or without an access service.

Select the route **before** checking it. Live work always requires
a verified named assignment, the operator's identity and current rights.

- Every handoff, including managed SSH, requires the original full
  network ID and a successful `lazurio organization instructions <id> --json`.
  Preserve the ID, use only the returned `directory` for `<org>` and
  apply the returned rules locally. A missing ID does not turn a handoff
  into a direct request. The network ID and T3 link ID are distinct.
- A user working directly in an assigned Work Environment may have no
  Personal Environment. Only for a direct request with a single exact
  checkout path already approved by the Organization, verify the local
  route independently. For example, check the Organization's recorded
  project assignment against the actual canonical checkout under
  `organizations/`, its origin and tracked local `AGENTS.md`. Match
  the assigned user's immutable GitHub ID, current membership and read
  permission, and the live Organization and root repository IDs to
  the approved identities. A matching name, a directory, the user's
  current working directory or a bare URL cannot establish these facts.
  Once the live checks pass, the only Git operations allowed before
  reading those rules are read-only checks of the approved checkout's
  `origin` and whether Git tracks `AGENTS.md`. This exception allows no
  lookup of subject matter or other checkout. Apply the local rules and
  linked procedure, then read the general Git instructions before further
  Git work. A Personal peer is not a prerequisite for this route.
- Direct work without such an approved path requires the same successful
  instructions command as above, with the verified full local network ID.
  The command checks a Personal binding as well, so it can refuse even
  a direct request without one. Never change routes after a refusal.

Keep the rules in Work. Neither command chooses the user's intent,
grants access or performs the handoff.

Use each command only on a version that supports it.
On refusal, missing support or insufficient evidence, explain what is
missing and stop the dependent step. Do not substitute catalog scans, an
export or an alternative identity. Only an **explicitly supplied verified
export** allows offline work inside the authorized copy. Verify a single
actual path in its tree, then read the rules and linked procedure there.
An export establishes no live identity or permissions.

Only the non-public Work profile with the user's own GitHub sign-in
uses the instructions command. Recheck the named operator even when
the recorded profile still exists. Team, public access and a legacy
binding alone do not establish eligibility. See the
[content sync contract](content-sync.md) for the installed version.

In the [Sensitive profile](workspace-presets.md), a named assignment
provides no GitHub sign-in. Do not accept handoffs there. For direct
work verify assignment, identity, local rights and a single exact path
from an approved local source for that Organization. A directory name
or its existence cannot establish the path. On missing or conflicting
evidence explain the gap and stop only dependent work. Use local rules
and their linked procedure before selecting material. Give the result
to the person without repository changes, GitHub sign-in or Integrations.

Enter the selected directory. The path `organizations/<org>/AGENTS.md`
is relative to the Folder root. When using `instructions`, apply the returned
content directly. On a verified direct path, apply the tracked local rules.
In all cases, read the referenced procedure before advice or research, even in the
general manual. Keep the work and all later searches inside the selected
checkout. Never work from the Folder root or use globs across Organizations.
This includes read-only questions about plan scope, handover and review
responsibility. Cite the rule. If the Organization is known but its rules
are unavailable, name the gap and do not infer a procedure. The PR,
handover and Git sections point back to this lookup. Read the local
procedure before applying general Git guidance.

Wait for the rules and linked procedure to return before choosing dependent
material in a later call. Independent work may proceed. For module lookup
inside the verified Work directory, check `lazurio.organization.json` and
its `manifests.modules` pointer to the adjacent `modules.manifest.json`.
Require a unique matching `module_slots` entry. Check its relative `path`,
containment, repository identity and access, including the home Organization
for a guest. Reject symlinks, traversal and conflicts. A missing manifest or
legacy projection alone cannot support this lookup. Stop that step without
guessing. Apply the nearest module `AGENTS.md` and linked procedure before
selecting data, including documentation. Search only inside the verified
checkout. Even `module list` and `module status` load the shared catalog.
Before creating a module, check similar accessible entries under the same
rules. An incomplete view cannot establish absence. Only a complete check
without a match leads to the existing creation process within current rights.
Even the Organization creation plan reads the shared catalog. It requires
authority for that broader read. Post-merge Platform startup and health
checks belong to separately authorized maintenance. To verify a publication
of code or data, apply the module operation prerequisites before opening
the exact runtime URL. Never stop or restart a stable app or someone
else's running app for this check. If the change cannot be verified,
report the gap. This does not prevent cleaning up your own temporary
preview after demonstrating it. Routine maintenance such as `lazurio update` can sync multiple
repositories. Keep it separate from targeted discovery. See
[the catalog scope issue](https://github.com/Lazurio/LazurioPlatform/issues/1613).

An empty Integrations list cannot rule out a module. Before every listing,
including retries, account for Composio verification in an Organization
Environment. If it could read the entire catalog, establish isolation or
permission for the full read first. Otherwise stop the dependent step.
See [#1616](https://github.com/Lazurio/LazurioPlatform/issues/1616) for the
separate product behavior.
Choose a tool after identifying the application. Verify an external URL
through the Integration, documentation or a link the user supplied.
Sensitive has only the last two sources. Never infer a domain or path from
a name or open a public namesake. Distinguish an unavailable checkout, denied access, failed startup
and a missing URL. Confirm that a requested page actually opened. Where
the Environment has a shared screen, only one agent operates it at a time.
Leave other windows untouched and use the separate Environment browser
for web pages.

For a module app, follow “Module applications” in the same profile's
`manual/working-here.md`. On a handoff, the Personal sender uses the
verified T3 route above. The Work recipient applies the rules and runs
the browser at the destination, just as for direct Work. Return the
issued tab link without loading Work pages in the Personal browser.
Before web T3 Code `0.0.45-lazurio.6`, have the user open that link in
a separate tab and avoid `preview_open` for it. Apply the same precaution
for unknown versions, even without a browser at the sender. With managed
SSH, release the destination window only after the user takes over the tab
or the task demonstrably ends. Sending a link alone proves neither.
Without a viewer, releasing the last hold can end the tab after eight
seconds. If no authorized browser is available, give the verified link
and report the view unverified.

Keep discovery separate from operation. Before lifecycle commands or
opening a hosted address, verify permission to act and to read the
whole catalog for Organization work. Require isolation from Organizations
for personal modules. Stop the dependent step if either proof is missing.
Even a [gateway request](hosted-entry.md#the-internal-route-the-gateways-ensure)
can start an app. On macOS use Launchpad. In Sensitive the same Linux
CLI status check applies under separate authorization without GitHub
sign-in. Stop if the operation needs unavailable access. Only the user
opens Launchpad in their own browser. The Environment browser blocks it.
On the CLI route, check `module status` for the selected module, start only a
stopped app, then check again. Keep the same `--app` for a nondefault app.
For post-merge verification, pass the same declared package path with
`--app <package>` to `status`, `start` and `stop`. An unqualified stop
selects the default app. If you cannot prove the run is your own test,
leave it running and report the gap. Stable apps and other people's runs
must stay up. On macOS use Launchpad for the same selected app.
For unbuilt STAGING, the checkout must stay clean and you must prove you
started the stopped app yourself. The JSON from `module start` must show
`outcome: started`. Another caller could have started the app since the
status check. A successful exit with `outcome: already-managed` does not
prove your start. It cannot establish the running commit or permit cleanup.
If the run has since changed or you cannot verify it is still yours, leave
it running and report the gap.
[CLI JSON](../src/modules/module-cli.ts) exposes `healthy` and `runtime.url`
directly. Require true and the exact URL. Never replace the stable service
with a worktree preview. Show the preview before stopping its own process.
For `none` show the repository. Check `python-uv` manually using its README
before and after merge. Neither stack uses the application start command.

A question or standalone review requires no PR. Review the exact head.
Read “Worktree discipline” before edits or review. Public Work and Team
profiles keep changes and commits local and return the result to the user.
They still prohibit nested clones and require safe cleanup checks. Retain
the worktree and sidecar whenever a check fails, including for local-only
commits. Never push to satisfy cleanup. For profiles allowing PRs, within
live rights, preparation includes creating a dedicated worktree for a
repository change, committing, pushing to the PR branch and opening a PR
or issue. Use Draft from the first push or mark the PR in progress if
Draft is unavailable. Before planning or advising on a Draft PR, verify
the need for a plan and its scope. Ask for the Organization or a work link
if the target is unclear. Finish and verify work in the approved scope,
including minor fixes, in the same PR. Apply local rules to new scope.
Proceed without a new plan only if a verified local rule permits it.
Cite that rule.
Even when a repository permits a small change without a plan code, keep
the sidecar, verification and review. Use its naming convention without
inventing a code.

“Handover and independent threads” distinguishes delegation from explicit
takeover of a whole PR. Delegation leaves responsibility and verification
with the delegator. Contacting independent threads requires an explicit
user request. Check the local scope of a handover. One owner handles checks
and waiting, an independent reviewer assesses the change, and Publication
still requires a valid mandate. Where T3 Code supports it, the previous
owner stops watching. The recipient links the PR, reads its current state
and watches remaining checks or reviews. Watching through merge requires
the corresponding mandate. Delegates never start watches.

The responsibility map separates an unresolved module finding from a
proposed change. For a finding, mention the people named by CODEOWNERS and
the Module Maintainers with verified live rights in the module issue.
For a change, the map points to the push check and Publication rules.
Public and Sensitive profiles hand both cases to the user. They make no
GitHub writes or infrastructure proposals. The map keeps the server change
procedure and only directs users to Integration cards where available.

Without push access, propose the change in the same
repository in an unassigned issue. Follow “A repository you only read”
to verify human owners for the affected paths from CODEOWNERS, then
Organization Owners if necessary. Exclude bots and omit the mention if
nobody can be verified.
Mentioning an owner does not assign the issue. Escalate a missing right
only when the authorized operation needs it. A read-only proposal needs
no request for write access.

The root points to the applicable update procedure before the command.
“Safe habits” owns the deletion checks and clock commands. “Enabled tools”
explains what a listing means. Integration routing stays in the root.
Check these links against the manual generated for the same profile.
Read-only profiles must never point to a missing Git or escalation chapter.

## Before a personal read or write

In Personal, follow the Brain procedure before reading or writing through
Executor. Check current facts at their source. Keep Organization content
out of the Brain. The user's own instructions have a separate procedure
in Personal, local and eligible Work profiles (0233). Read it before
`lazurio folder instructions add`. Classify the request first. For a
requested habit agree on the exact text. Before the first Work entry,
explain Organization ownership and Admin visibility, then obtain explicit
consent to the wording. A notice in command output comes too late.
The limited exception for independently evidenced habits cannot authorize
that first Work entry or restore a line the user changed or removed.

A verified personal declaration permits targeted discovery. Creating
a personal module needs a separate isolation check. Even a dry run calls
`folderLeasePorts` in `src/modules/module-create.ts` and reads Organization
module declarations for port conflicts. Stop before planning if isolation
cannot be established, including on a computer with both kinds of content.
After user confirmation, recheck before creating the linked Personalspace
worktree on its own branch at `personalspace/.worktrees/<task>` for the
slot change. Recheck in that worktree before `--confirm`. In
`src/modules/module-create-run.ts`, `checkPersonal` can read the entire
catalog after repository creation, push and slot registration. A refusal
at that point cannot prevent the writes. Check isolation again before
recovery, Platform startup or health checks. No new permission follows
from the profile, plan or choice of worktree.

## Default instruction budget

Render the Linux Personal and Work fixtures in both locales with
`presetProfile` and `renderOutputs` as in
`tests/folder-template-revision.test.ts`. Count the complete UTF-8
`AGENTS.md` using `wc -w -c`, including markup, binding data, the built-in
voice and required tools. These four fixtures have no optional tools, tool
notes, custom voice or own instructions. The test counts whitespace-delimited
words on these fixtures and measures UTF-8 bytes separately.

The default fixtures use concise detail and direct coordination. The
adjacent technical compositions also change coordination and include
optional tools and a note. Their roots are 1845, 1981, 1805 and 1926 words
in the same order. Their difference cannot be attributed to detail alone.

| Revision 263 measurements | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Title and metadata | 6 | 6 | 6 | 6 |
| Framed voice | 367 | 368 | 367 | 368 |
| Environment | 46 | 48 | 32 | 33 |
| Boundaries | 55 | 66 | 49 | 52 |
| Context discovery | 164 | 173 | 134 | 144 |
| Buddy | 42 | 41 | 51 | 53 |
| How work is done here | 792 | 869 | 813 | 886 |
| Tools | 25 | 25 | 25 | 25 |
| Integrations | 116 | 124 | 113 | 119 |
| Manual links | 29 | 27 | 29 | 27 |
| **Complete words** | **1642** | **1747** | **1619** | **1713** |
| **Complete bytes** | 13377 | 12862 | 13472 | 12946 |
| Words over 1200 | 442 | 547 | 419 | 513 |

The 800–1200 word goal remains unmet. The built-in voice itself takes
345 or 346 words. Discovery must precede the first lookup (F14, F44).
Agents need the enabled tool purposes (F18), account and route checks,
unverified states and connection limits (F42) before using a service.

The remaining space for the entire work section at 1200 words is 350,
322, 394 and 373 words. The following lines alone exceed it. F14 keeps
the six worktree and Publication bullets, the question tool and fallback,
the update mandate, the distinction between access and consent, the
offline response and the public issue safeguards visible before action.
The counts describe the current wording. Only some passages have fixed
wording, including Publication and the user-facing offline message.

| Within the work section | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Worktree, Ready and Publication | 159 | 200 | 159 | 200 |
| Questions | 57 | 59 | 57 | 59 |
| Updates | 24 | 23 | 30 | 27 |
| Full access and sandbox | 71 | 73 | 71 | 73 |
| Technical findings | 44 | 45 | 44 | 45 |
| Push check and read-only proposal | 40 | 48 | 40 | 48 |
| **Subtotal** | **395** | **448** | **401** | **452** |

The command lines are capped at 23 and 24 words for Personal, 31 and 36
for Work. The Work checkout line has a separate 25-word cap. Each
overrun above 1200 is limited to the exact fixture.

| Complete instructions and all manual pages | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Words | 31735 | 38303 | 34707 | 41959 |
| UTF-8 bytes | 237817 | 241467 | 260952 | 265361 |

| Skills and totals | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| One skill tree, words | 6319 | 7680 | 8843 | 10895 |
| One skill tree, bytes | 47120 | 48132 | 65939 | 67876 |
| Root, manual and one tree, words | 38054 | 45983 | 43550 | 52854 |
| Root, manual and one tree, bytes | 284937 | 289599 | 326891 | 333237 |
| All files including both trees, words | 44373 | 53663 | 52393 | 63749 |
| All files including both trees, bytes | 332057 | 337731 | 392830 | 401113 |

Excluding just the profile comment and the Preset, Name, Owner, Tailnet
and Host lines leaves 1604, 1708, 1593 and 1687 words respectively.
These counts retain the built-in voice.

The remainder includes language and profile rules, delegation, live rights,
review, network and data boundaries, output handling and pointers to the
applicable procedures. The tests cap each section and the complete file
per fixture. They also cap the combined words and bytes of the file and
all manual pages so moving a procedure cannot hide total growth. These
are regression limits for these fixtures. They grant no extra input space.

## Evidence and limits

The routing tests exercise both languages, including unresolved scope and
assignment without a matching peer. The Folder revision digest covers the
rendered outputs of the pinned compositions, including both skill trees.
The size tests check a full plain voice, permitted splits and an isolated
pair of individual maxima. The last case must still fail the preferences
planner's shared 8192-byte budget including framing.

`tests/folder-app-opening.test.ts` follows the generated links and checks
the order of the browser, catalog and health instructions in both languages.
It includes profiles with and without a browser. These checks do not
perform a live handoff or start a deployed app.

The comparison uses main at `ae568cdb1aa0` (revision 206, including
#1617 and the test change in #1620). Revision 205 at `7d0550712f74`
is the historical baseline. Across all 112 compositions, revision 263
saves 777–1844 root words and 5008–9696 root bytes against either.
With both skill trees the savings are 1432–6523 words and 8796–37225
bytes against 206, or 1432–6411 words and 8796–36567 bytes against 205.
One skill tree can grow by up to 89 words or 949 bytes against 206.
Against 219 the root saves 77–178 words and 195–740 bytes. Including
manuals saves 418–928 words and 2242–4666 bytes. With both skill trees
the savings are 360–1463 words and 1292–6512 bytes.

From 230 at `fc0f7a8e8f18` to 258, only two manual pages change after
normalizing the revision marker. All 112 Admin chapters link to the
full live role check in the mechanisms chapter before administrative
actions. The 64 applicable Environment manuals retain the connected
computer procedure from 206. From 230 to 263 the four default totals
including manuals fall by 157, 188, 115 and 138 words and by 1373, 1341, 1009 and 972 bytes.
All skills except `module-standard` match 230 after marker normalization.
The 420 skill pairs agree across harnesses. The Buddy and employee
comparisons cover both locales with default and synthetic preferences
and normalize only the template marker. No input limit changes.

After normalizing the revision marker, only two lines in each of 92
roots change from 258 to 259. The shorter diagnostics line offsets the
merge clarification. Word counts stay fixed. Each affected Czech root
saves one byte and each English root saves nine. The 20 roots without
GitHub write access and all manuals and skills match 258.

Review and branch rules still apply. Verify the exact head and green CI
before merging. When approval is required, verify that it is fresh for
that head. Decisions 0250 and 0255 distinguish access changes in an
Organization where Lazurio only operates the servers. A sole live Owner
without an Organization Henry may open and merge their own access change
without a separate approval. If the server operator opens the change at
the Owner's request, the Owner must approve the exact head and merge it.

From 259 to 260, all 100 hosted roots require reading both device
procedures before adding a computer or connecting a laptop. Of these,
28 also distinguish direct work from handoffs in the root and Environment
manual. Shorter captions for the same three issue links in 92 work
manuals offset the added instructions. All root word counts stay fixed.
The four default totals with manuals fall by 44, 59, 10 and 20 words
and by 312, 321, 11 and 26 bytes. All other files match 259 after
normalizing the revision marker.

From 260 to 261, 28 Work roots and their Environment manuals distinguish
the two read-only target checks from later Git operations. In 76 work
manuals the Publication step now points to the application prerequisites,
protects stable and other people's apps and requires reporting gaps.
Of those manuals, 28 also clarify the order of local and general Git
procedures. The four default totals with manuals fall by 16, 18, 8 and
7 words and by 68, 79, 5 and 5 bytes. All other files match 260 after
normalizing the revision marker.

From 261 to 262, only the post-merge step in both copies of
`module-standard` changes after normalizing the revision marker. In all
112 compositions, status, start and stop name the same package on the
CLI route. Each Czech copy saves 2 words and 9 bytes. Each English copy
saves 3 words and 5 bytes.

From 262 to 263, only two verification steps in `module-standard` change
after normalizing the revision marker. The shorter checklist reminder
offsets the requirement to prove a new start for unbuilt STAGING. Across
112 compositions, each Czech copy saves 1 word and 7 bytes. Each English
copy saves 6 words and 6 bytes.

The largest root uses 18440 bytes, or 24020 with an 8192-byte voice.
Among 68 eligible compositions the maximum with 4096 bytes of own
instructions is 22701 bytes. Rendering both individual maxima together
in isolation reaches 28281 bytes, leaving 4487 of the 32768 bytes.
With 80 synthetic short aliases in one Organization, the Czech and English
roots take 17509 and 17001 bytes, or 27532 and 27355 with both maxima.
This sample cannot bound arbitrary route names,
tool notes or Markdown fences. The overflow check verifies that both
blocks are withheld together, the notice is visible and the saved text
survives intact.

These checks verify generated bytes. To evaluate agent behavior, start a
fresh conversation with the recorded revision and inspect the first lookup,
destination, evidence and side effects. Include an ambiguous stock request,
a known module missing from Integrations, a personal request, denied access,
an unhealthy application, a read-only question and a repository change.
Existing conversations may retain prior instructions. Use the normal Folder
refresh path and respect drift in edited files.
