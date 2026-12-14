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
   Look up personal modules in the personal catalog. Store only a link to
   Organization work in the Brain.
3. For Organization work from a Personal Environment, use an existing verified
   T3 Code link to the assigned Work Environment. If the link is missing or
   fails, use only managed SSH with the configured target ID and pinned host
   key. Verify identity, destination and live rights on either path. A managed
   SSH route can exist without a handover peer. Confirmation of a different
   peer cannot create a route.
   If a route or permission is missing, explain the gap and stop that
   step. Never request Organization records in personal chat as a
   workaround. Never pair automatically. The Personal profile links from
   `manual/working-here.md` to the routes in `manual/this-machine.md`.
4. Name the verified target Organization in the handoff. Include only the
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

At the destination, verify identity and current rights before consulting
the Organization catalog. `lazurio organization list --json` returns the
full catalog, including modules. It has no single-Organization filter.
Require one unambiguous match in `organizations` for the verified target.
Extract only that entry’s `directory` locally for `<org>` in
`organizations/<org>/`. Never print or forward the full catalog.
The slug in `organization`, display name and GitHub login can all differ
from this directory. For an export verify the actual directory tree.
Enter the selected directory. The path `organizations/<org>/AGENTS.md`
is relative to the Folder root. Read that file and the procedure it
references first, before advice or substantive research, even in the
general manual. Keep the work and all later searches inside the selected
checkout. Never work from the Folder root or use globs across Organizations.
This includes read-only questions about plan scope, handover and review
responsibility. Cite the rule. If the Organization is known but its rules
are unavailable, name the gap and do not infer a procedure. The PR,
handover and Git sections point back to this lookup. Read the local
procedure before applying general Git guidance.

Choose sources only after reading those rules and the linked procedure.
Within a module, apply its nearest `AGENTS.md` before selecting data.
Consult the map, glossary and applicable skills. Check the module catalog
and search relevant checkouts directly, since root search can miss
ignored repositories. An empty Integrations list cannot rule out a module.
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

## Default instruction budget

Render the Linux Personal and Work fixtures in both locales with
`presetProfile` and `renderOutputs` as in
`tests/folder-template-revision.test.ts`. Count the complete UTF-8
`AGENTS.md` using `wc -w -c`, including markup, binding data, the built-in
voice and required tools. These four fixtures have no optional tools, tool
notes, custom voice or own instructions. The test counts whitespace-delimited
words on these fixtures and measures UTF-8 bytes separately.

| Revision 219 measurements and limits | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Title and metadata | 6 | 6 | 6 | 6 |
| Framed voice | 370 | 372 | 370 | 372 |
| Environment | 46 | 48 | 32 | 33 |
| Boundaries | 55 | 66 | 49 | 52 |
| Context discovery | 185 | 196 | 136 | 146 |
| Buddy | 47 | 46 | 51 | 53 |
| How work is done here | 883 | 970 | 910 | 994 |
| Tools | 60 | 63 | 60 | 63 |
| Integrations | 125 | 131 | 122 | 126 |
| Manual links | 29 | 27 | 29 | 27 |
| **Complete words** | **1806** | **1925** | **1765** | **1872** |
| **Complete bytes** | **14115** | **13571** | **13993** | **13383** |
| Words over 1200 | 606 | 725 | 565 | 672 |

Revision 219 exceeds the 800–1200 word goal. The built-in voice itself takes
345 or 346 words. Discovery must precede the first lookup (F14, F44).
Agents need the enabled tool purposes (F18), account and route checks,
unverified states and connection limits (F42) before using a service.

With the other sections above, a 1200-word file leaves 277, 245, 345 and
322 words for the entire work section. The following lines alone exceed
that space. They keep the consent and revocation rules, the question tool
and fallback, the update mandate, the distinction between access and
consent, the offline response and the public issue safeguards visible.

| Within the work section | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Worktree, Ready and Publication | 159 | 200 | 159 | 200 |
| Questions | 58 | 62 | 58 | 62 |
| Updates | 35 | 36 | 45 | 45 |
| Full access and sandbox | 85 | 92 | 85 | 92 |
| Technical findings | 45 | 45 | 45 | 45 |
| **Subtotal** | **382** | **435** | **392** | **444** |

The checkout rule is capped at 38 words in Czech and 40 in English.
The push check and read-only proposal have independent limits of 40 and
48 respectively. Each overrun above 1,200 is limited to the exact fixture.
The target stays unchanged.

| Complete instructions and all manual pages | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Words | 32445 | 39175 | 35205 | 42597 |
| UTF-8 bytes | 242045 | 245755 | 263536 | 267982 |

Excluding just the profile comment and the Preset, Name, Owner, Tailnet
and Host lines leaves 1768, 1886, 1739 and 1846 words respectively.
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

Against 217, all 84 non-personal compositions match after normalizing
the revision marker. The 28 Personal compositions change only the root
and the working and machine manuals. Root word counts hold. Including
manuals, Czech saves seven words and 39 bytes, English saves 23 bytes
at the same word count. Against 205, the combined savings across all
112 compositions are 1077–5675 words and 7385–33585 bytes.
The 420 skill pairs match across harnesses. Both separate Buddy outputs
match the base in both languages with default and synthetic preferences
after normalizing the revision marker.

In the revision 219 stress check, among 68 eligible
compositions, the largest isolated render with both an 8192-byte voice
and 4096 bytes of own instructions is 29021 bytes. The document ceiling
remains 32768 bytes. With 80 synthetic short aliases in one Organization,
the Czech and English defaults take 18222 and 17686 bytes, or 28245 and
28040 with both maxima. This sample cannot bound arbitrary route names,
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
