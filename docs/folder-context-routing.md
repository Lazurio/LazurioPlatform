# Finding the right context in the Lazurio Folder

`src/folder/render.ts` supplies the short rules for both languages.
`src/folder/manual.ts` shares the routing rule and supplies procedures.
The generated Folder points to each Organization's own instructions.
It supplies no business dictionary, access grant or new connection.

## Before the first lookup

1. Use the request, conversation and verified assignments to choose the scope.
   If several Organizations fit, ask which to include before reading
   personal or Organization data. Do not reconfirm a verified target.
2. For personal context in a Personal Environment, start with the Brain.
   Use the personal catalog only when its isolation is verified. Store only a link to
   Organization work in the Brain.
3. For Organization work use the full network ID of the verified assignment
   in `lazurio organization target <id> --json`. A name, a directory and an
   SSH alias alone cannot establish the assignment. Resolve ambiguity before
   calling. Use the returned `environmentId` for the existing T3 Code link.
   Check the destination and current rights. Only for a transport failure or
   missing link use managed SSH, independently checking the same assignment,
   target, pinned key and rights. A managed SSH route can exist without a
   handover peer. Confirmation of a different peer cannot create a route.
   Never pair or solicit Organization records in personal chat.
4. Send only the same network ID, the verified Organization, the
   task, constraints and required result or evidence. Keep personal files,
   Brain content and credentials private. Follow the destination's instructions
   from the first lookup through execution and verification. Return only the
   needed result, safe verifiable evidence and decisions for the user in the
   same conversation. Keep records in their owning Organization.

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
the Organization name or a link to the affected work before reading any
personal or Organization data. Do not search candidates. Continue
independent work. Target verification guidance is always available.

For direct work in a Work Environment and for handoffs, verify the
assignment, identity and live rights. Use the full assigned network ID in
`lazurio organization instructions <id> --json`. Keep the ID unchanged across
the handoff. The network ID and the T3 link identifier have distinct uses.
Use only the returned `directory` for `<org>` and apply the returned rules
locally. Do not send them back to the Personal Environment. Neither command
chooses the user's intent, grants access or performs the handoff.

These routes require a version that supports the corresponding command.
On refusal, missing support or insufficient evidence, explain what is
missing and stop the dependent step. Do not substitute catalog scans, an
export or an alternative identity. Only an **explicitly supplied verified
export** allows offline work inside the authorized copy. Verify a single
actual path in its tree, then read the rules and linked procedure there.
An export establishes no live identity or permissions.

The Work and Sensitive profiles with the user's own GitHub sign-in give
the same read-only lookup instructions. A recorded profile can outlive
its assignment. Without a verified named operator, stop before lookup.
A Team assignment, a public profile or a legacy binding alone cannot prove
eligibility. Sensitive outputs still go to the person without GitHub writes
or Integrations. Other profiles retain their own discovery and access limits.
See the [content sync contract](content-sync.md) for the installed version.

Enter the selected directory. The path `organizations/<org>/AGENTS.md`
is relative to the Folder root. Use the returned content directly and
read the procedure it references first, before advice or substantive research, even in the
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
Routine maintenance such as `lazurio update` may sync multiple repositories.
It is separate from targeted discovery.

An empty Integrations list cannot rule out a module.
Choose a tool after identifying the application. Use the verified lifecycle
URL or another authoritative link. Never guess a domain or open a public
namesake. Distinguish an unavailable checkout, denied access, failed startup
and a missing URL. Confirm that a requested page actually opened. Where
the Environment has a shared screen, only one agent operates it at a time.
Leave other windows untouched and use the separate Environment browser
for web pages.

A question or standalone review requires no PR. Review the exact head.
Read “Worktree discipline” before edits or review. Within the profile and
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

## Default instruction budget

Render the Linux Personal and Work fixtures in both locales with
`presetProfile` and `renderOutputs` as in
`tests/folder-template-revision.test.ts`. Count the complete UTF-8
`AGENTS.md` using `wc -w -c`, including markup, binding data, the built-in
voice and required tools. These four fixtures have no optional tools, tool
notes, custom voice or own instructions. The test counts whitespace-delimited
words on these fixtures and measures UTF-8 bytes separately.

| Revision 220 measurements | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Title and metadata | 6 | 6 | 6 | 6 |
| Framed voice | 370 | 372 | 370 | 372 |
| Environment | 46 | 48 | 32 | 33 |
| Boundaries | 55 | 66 | 49 | 52 |
| Context discovery | 167 | 180 | 136 | 146 |
| Buddy | 47 | 46 | 51 | 53 |
| How work is done here | 802 | 879 | 825 | 897 |
| Tools | 25 | 25 | 25 | 25 |
| Integrations | 117 | 126 | 114 | 121 |
| Manual links | 29 | 27 | 29 | 27 |
| **Complete words** | **1664** | **1775** | **1637** | **1732** |
| **Complete bytes** | **13465** | **12952** | **13584** | **13066** |
| Words over 1200 | 464 | 575 | 437 | 532 |

The 800–1200 word goal remains unmet. The built-in voice itself takes
345 or 346 words. Discovery must precede the first lookup (F14, F44).
Agents need the enabled tool purposes (F18), account and route checks,
unverified states and connection limits (F42) before using a service.

The remaining space for the entire work section at 1200 words is 338,
304, 388 and 365 words. The following lines alone exceed it. F14 keeps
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

The command lines are capped at 29 and 32 words for Personal, 34 and 38
for Work. The Work checkout line has a separate 27-word cap. Each
overrun above 1200 is limited to the exact fixture.

| Complete instructions and all manual pages | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Words | 32091 | 38805 | 35082 | 42482 |
| UTF-8 bytes | 239684 | 243410 | 263212 | 267717 |

Excluding just the profile comment and the Preset, Name, Owner, Tailnet
and Host lines leaves 1626, 1736, 1611 and 1706 words respectively.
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

Across all 112 compositions, revision 220 saves 77–150 root words and
116–667 root bytes against 219. Including every manual page saves 60–370
words and 19–2375 bytes against 219, or 1143–5822 words and 7404–34265
bytes against 205. All 420 skill pairs match across harnesses. The skills
and both separate Buddy outputs retain their content after normalizing
the revision marker. The Buddy check covers both languages with default
and synthetic preferences.

The largest root uses 18350 bytes, or 23930 with an 8192-byte voice.
Among 68 eligible compositions the maximum with 4096 bytes of own
instructions is 22789 bytes. Rendering both individual maxima together
in isolation reaches 28369 bytes, leaving 4399 of the 32768 bytes.
With 80 synthetic short aliases in one Organization, the Czech and English
defaults take 17572 and 17067 bytes, or 27595 and 27421 with both maxima.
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
