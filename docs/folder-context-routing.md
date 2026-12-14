# Finding the right context in the Lazurio Folder

`src/folder/render.ts` supplies the short rules for both languages.
`src/folder/manual.ts` shares the routing rule and supplies procedures.
The generated Folder points to each Organization's own instructions.
It supplies no business dictionary, access grant or new connection.

## Before the first lookup

1. Use the request, conversation and verified assignments to choose the scope.
   If a stock report could belong to two Organizations, ask which one before
   opening either catalog, business data, the Brain or personal files.
2. For personal context in a Personal Environment, start with the Brain.
   Look up personal modules in the personal catalog. Store only a link to
   Organization work in the Brain.
3. For Organization work from a Personal Environment, use an existing verified
   T3 Code link to the assigned Work Environment. If the link is missing or
   fails, use only managed SSH with the configured target ID and pinned host
   key. Verify identity, destination and live rights on either path. A managed
   SSH route can exist without a handover peer. Confirmation of a different
   peer cannot create a route.
   Stop the affected step if access is missing. Never pair automatically.
4. Name the verified target Organization in the handoff. Include only the
   task, constraints and required result or evidence. Keep personal files,
   Brain content and credentials private. Follow the destination's instructions
   from the first lookup through execution and verification. Return only the
   needed result, safe verifiable evidence and decisions for the user in the
   same conversation. Keep records in their owning Organization.

## Inside the target

Answer general questions without looking up an Organization. For local
advice or work, identify the Organization from the request, handoff or
conversation. A folder, Owner, Team or general manual cannot establish
the target. If unclear, ask before reading any Organization's data.
Verify identity and current permissions.

Read the selected entry's `directory` from `lazurio organization list --json`
at the destination. It fills the placeholder in `organizations/<org>/`.
The slug in `organization`, display name and GitHub login can all differ
from this directory. For an export verify the actual directory tree.
Once the target is clear, open `organizations/<org>/AGENTS.md` and the
procedure it references before the first search or advice on local rules.
This includes read-only questions about plan scope, handover and review
responsibility. Cite the rule or say what evidence is missing. The PR,
handover and Git sections point back to this lookup. Read the local
procedure before applying general Git guidance.

Read the map, glossary and applicable skills. Check the module
catalog and search relevant checkouts directly, since root search can miss
ignored repositories. An empty Integrations list cannot rule out a module.
Choose a tool after identifying the application. Use the verified lifecycle
URL or another authoritative link. Never guess a domain or open a public
namesake. Distinguish an unavailable checkout, denied access, failed startup
and a missing URL. Confirm that a requested page actually opened. Where
the Environment has a shared screen, only one agent operates it at a time.
Leave other windows untouched and use the separate Environment browser
for web pages.

A question requires no repository change. A review uses the specified head.
For repository edits, follow the applicable worktree, PR, review and
Publication rules. Read “Worktree discipline” before edits or review.
Even when a repository permits a small change without a plan code, keep
the sidecar, verification and review. Use its naming convention without
inventing a code. “Handover and independent threads” identifies the owner
of the next step. Delegation leaves verification with the delegator and
grants no authority to message independent threads. That contact needs
an explicit user request. Profile restrictions and live rights still apply.

Where the profile and live rights permit, opening a PR or filing an issue
is preparation. Without push access, propose the change in the same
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

| Revision 211 measurements and limits | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Title and metadata | 6 | 6 | 6 | 6 |
| Framed voice | 370 | 372 | 370 | 372 |
| Environment | 46 | 48 | 32 | 33 |
| Boundaries | 55 | 66 | 49 | 52 |
| Context discovery | 192 | 201 | 139 | 150 |
| Buddy | 47 | 46 | 51 | 53 |
| How work is done here | 893 | 982 | 911 | 995 |
| Tools | 60 | 63 | 60 | 63 |
| Integrations | 125 | 131 | 122 | 126 |
| Manual links | 29 | 27 | 29 | 27 |
| **Complete words** | **1823** | **1942** | **1769** | **1877** |
| **Complete bytes** | **14316** | **13710** | **14041** | **13414** |
| Words over 1200 | 623 | 742 | 569 | 677 |

Revision 211 exceeds the 800–1200 word goal. The built-in voice itself takes
345 or 346 words. Discovery must precede the first lookup (F14, F44).
Agents need the enabled tool purposes (F18), account and route checks,
unverified states and connection limits (F42) before using a service.

With the other sections above, a 1200-word file leaves 270, 240, 342 and
318 words for the entire work section. The following lines alone exceed
that space. They keep the consent and revocation rules, the question tool
and fallback, the update mandate, the distinction between access and
consent, the offline response and the public issue safeguards visible.

| Within the work section | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Worktree, Ready and Publication | 160 | 201 | 160 | 201 |
| Questions | 58 | 62 | 58 | 62 |
| Updates | 35 | 37 | 48 | 48 |
| Full access and sandbox | 85 | 92 | 85 | 92 |
| Technical findings | 46 | 47 | 46 | 47 |
| **Subtotal** | **384** | **439** | **397** | **450** |

The checkout rule is capped at 39 words in Czech and 41 in English.
The push check and read-only proposal have independent limits of 40 and
48 respectively. Each overrun above 1,200 is limited to the exact fixture.
The target stays unchanged.

| Complete instructions and all manual pages | Personal cs | Personal en | Work cs | Work en |
| --- | ---: | ---: | ---: | ---: |
| Words | 32585 | 39410 | 35317 | 42814 |
| UTF-8 bytes | 242914 | 246663 | 264141 | 268713 |

Across the same 112 compositions, revision 211 saves 911–5450 words
and 6331–32515 bytes combined compared with revision 205. Both include
the same access and identity guidance (0254). Compared with revision 210,
the combined savings are 12–121 words and 4–534 bytes. For the four
defaults above, excluding just the profile comment and the Preset,
Name, Owner, Tailnet and Host lines leaves 1785, 1903, 1743 and 1851
words respectively. These counts retain the built-in voice.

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
planner's shared 8192-byte budget including framing. Among 68 eligible
compositions, the largest isolated render with both an 8192-byte voice
and 4096 bytes of own instructions is 29218 bytes. The document ceiling
remains 32768 bytes. With 80 synthetic short aliases in one Organization,
the Czech and English defaults take 18423 and 17825 bytes, or 28446 and
28179 with both maxima. This sample cannot bound arbitrary route names,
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
