# Elastic License 2.0

Matěj selected **Elastic License 2.0**, SPDX `Elastic-2.0`, for newly
owned Platform code, documentation, supplied first-party runtime and embedded
first-party templates on 2026-09-08. The [LICENSE](../LICENSE) is the unmodified
[official Elastic text](https://github.com/elastic/elasticsearch/blob/a92a647b9f17d1bddf5c707490a19482c273eda3/licenses/ELASTIC-LICENSE-2.0.txt).
Its SHA-256 is `48255018b41fc0e965b1115af7e6779bc218bb8a6747d561da800d5022622aa2`.
The licensor and copyright notice name the registered company Human and Machine s.r.o.
Since 2027-01-01 the templates written into repositories are
[MIT-0](#templates-of-a-root-and-a-module-mit-0) instead.

This is source-available software, not OSI open source. There is no automatic
two-year transition to Apache. Personal and internal company use, including a
rented server or internal cloud deployment, is allowed subject to the license.
An external implementer may configure Lazurio for a customer's own internal use;
that alone is not the customer-facing managed service reserved here, provided the
implementer does not operate a service exposing Lazurio functionality to third parties.
The restriction concerns offering a hosted or managed service to third parties
that exposes a substantial set of the software's features or functionality; it
applies even when the service is free. Such use needs a separate agreement from
the licensor. It is not a prohibition on every kind of hosting. License-key and
notice protections also apply; the standard text controls over this summary.
See the [official FAQ](https://www.elastic.co/licensing/elastic-license/faq).

Human and Machine s.r.o. may separately contract approved partners to provide managed
Lazurio services. That permission comes from an individually agreed commercial license;
it is not granted by repository access, contribution, Organization membership or the
public ELv2 terms. Exact commercial terms are intentionally not defined here.

Private Lazurio Account/Auth, Lazurio Dashboard and managed-hosting components composed
through `HumanAndMachineEmpire` remain under their own proprietary terms. They are
optional company services, not required dependencies of a self-hosted Lazurio Environment.

| Material | License boundary |
| --- | --- |
| Newly owned Platform code and documentation | Elastic-2.0 and the accompanying copyright notice |
| The Environment browser's contract: `src/browser/contract/`, the shell artifact's `browserContract` files and the functions T3 Code's overlay copied from `holds.ts` at 49d54c9 | MIT, the module's own licence file ([below](#the-environment-browsers-contract-mit)) |
| Lazurio's icons: `apps/web/src/icons/paths.ts` | MIT, their own [LICENSE](../apps/web/src/icons/LICENSE) beside them, for anyone to use (decision F76 point 3, 2026-12-27). One drawing, `key`, is Lucide's `key-round` with its numbers rounded and stays under Lucide's ISC licence, which the same file carries |
| Templates of an Organization's root and of a Module, as files here and as written into a repository, earlier copies included | MIT-0, no conditions ([below](#templates-of-a-root-and-a-module-mit-0)) |
| Supplied first-party runtime and the instructions, skills and manual Lazurio writes into the Folder | Elastic-2.0; retain the license and notices when copying these portions |
| Existing reused code/assets | Exact original license and provenance; separate permission for intended reuse |
| Binaries and dependencies | First-party parts under Elastic-2.0; bundled third-party components retain their original licenses and notices |
| User-authored data, custom profiles and projects | Running the generator does not relicense the user's content; what it writes from the MIT-0 templates comes without conditions |
| Marketplace submissions | Authors' own licenses and submission terms; catalog membership does not relicense them |

## Templates of a root and a Module: MIT-0

Owner decision on 2027-01-01. Asked whether the files that Lazurio writes into an
Organization's repositories should belong to the Organization without conditions,
the ten files of its founding and the base of a new Module, the Owner answered:
„Ano, bez podmínek“ ("Yes, without conditions"). MIT-0 is the MIT License without
the duty to carry its notice, so nobody has to keep a licence file or a mention of
Lazurio. It covers:

1. `src/organizations/root-template/`, under its own
   [LICENSE](../src/organizations/root-template/LICENSE), and the two manifests
   of a root that `src/organizations/founding-plan.ts` composes.
2. `src/modules/templates/`, a personal Module's layer included, under its own
   [LICENSE](../src/modules/templates/LICENSE), `src/modules/readiness-job.yml.tmpl`
   and what `src/modules/scaffold.ts` composes for a new Module:
   `lazurio.module.json`, its slots in the manifests and what `--data` adds.

The grant is for the text that lands in the repository. The code that composes it,
the workflows and packages it calls and the rest of the Platform keep their own
terms. The licence files stay here: neither command writes them.

**Copies written before, and personal Modules.** Owner decision on 2027-01-02 UTC.
Asked whether the files Lazurio had founded earlier and the instructions in
personal Modules should belong to their holders without conditions too, the Owner
answered: „Ano, obojí“ ("Yes, both"). Human and Machine s.r.o. therefore grants
everyone the terms of MIT-0 for every copy of a file that Lazurio wrote from its
templates into an Organization's repository or a personal Module before this
change, whatever terms applied to the templates then. The grant does not reach what
such a copy contains of other authors: in Modules founded earlier, the five files
named below keep the MIT terms and notices of the starters of Astro, Starlight and
create-vite. Lazurio itself keeps its licence.

**No starter of a framework.** Five files of the Module's templates matched public
starters under MIT, whose notice has to go with every copy: the `tsconfig.json` of
`astro` and of `astro-starlight`, `content.config.ts` of `astro-starlight`, and
`index.html` and `main.tsx` of `vite-react`. On 2027-01-02 they were replaced by
files written without sight of a starter or of the earlier files, from what a
Module needs and from the interfaces of the installed packages (#1953 holds the
brief and the author's report). Where an interface allows one way only, such as
Starlight's collection `docs` in `content.config.ts`, another author arrives at
the same lines. The packages a Module depends on are not copied and keep their
licences.

## The Environment browser's contract: MIT

Decision F50 point 6 (2026-10-12) licenses the Environment browser's contract
under the MIT License. The forks that take it, T3 Code under MIT and Lazurio
MausBot and agent-browser under Apache-2.0, can then vendor it without becoming
mixed-licence, and it can go upstream with them. Its terms are the module's own
[LICENSE](../src/browser/contract/LICENSE), which names the licensor of
[NOTICE](../NOTICE). The exception covers exactly three parts:

1. The directory `src/browser/contract/`: the contract module, its pure and
   Node parts, and its executable vectors with their README. It holds nothing
   from outside it; a later import from elsewhere into the module needs the
   exception widened by a decision, or the code moved in.
2. The files a release's shell artifact lists under `browserContract` in its
   `artifact.json`: below `browser-contract/`, the module's two parts as ES
   modules with their declarations, its vectors with their README, and its
   licence file. The archive's root `LICENSE` is the Elastic text for its
   other files, and its `NOTICE`, which a fork keeps beside the vendored files,
   names this exception (F50 point 5's addendum of 2026-10-14).
3. By the grant recorded in decision F50 point 6 (2026-10-12), the functions
   the T3 Code fork's overlay copied from `src/browser/people/holds.ts` at
   49d54c9 into `apps/server/src/lazurio/holders.ts`, as that file's header
   lists them: `BootTime`, `readBootClock`, `parseBootTime`, `RecordedTab`,
   `LiveTabs`, `parseLiveTabs`, `keptTabs`, `isStrip`, `holderDirectory`,
   `liveTabsPath`, `parseHolder`, `holderFileText`, `parseHolderRecords`,
   `replaceOwnerFile`, `processAlive` and `watchHolds` (there
   `watchDirectories`). They are the contract's code in an earlier place.

The repository's root LICENSE stays Elastic-2.0, and so does every other Platform
file the shell artifact ships. Platform code that
imports the module carries the parts it uses into the files built from it,
and those parts stay under the module's MIT terms and notice (its LICENSE, of
the same licensor) inside files that are otherwise Elastic-2.0:

- the shell artifact's `shell.js`: the target-id check, the strip grammar, the
  view-address and view-path rules, and the Environment id (`environmentIdOf`,
  `isEnvironmentId`);
- the shell artifact's `contract.js`: `environmentIdOf` and `isEnvironmentId`,
  which the shell's documents read;
- the view page's script, which the view serves at `/assets/view.js`: the
  target-id check, the view-path rule and the writers of the view's paths and
  addresses, and the Environment id;
- the Launchpad's own pages, which its executable serves: the rules Nová
  karta and the browser panel read.

A fork takes the contract from the module's own files, the shell artifact's
`browser-contract/`, not from these.

## Provenance and audit

The current proof was newly authored in this task at Matěj's direction;
no legacy implementation was imported. The organization legal-identity record
verifies the exact company name used in NOTICE. This is a scoped first-party
grant, not an assertion of ownership over other contributors' or users' work.
Before accepting outside contributions or importing existing material, establish
its authorship, inbound rights and notices explicitly. Company registration alone does
not establish ownership of pre-existing or third-party contributions; the contribution
process must preserve the licensor's rights to offer separately contracted licenses.

The legacy CLI manifest declares `FSL-1.1-ALv2`. This change does not relicense
that source. Dependencies remain pinned; product distribution must inventory
actual bundled components and ship their required notices. No product binary is
released by this preparation.

Before this decision, the public bootstrap and foundation commits had no LICENSE
or Apache grant. No Apache or FSL grant was introduced during the discussion;
history is retained. This decision supersedes the open choice in the initial
foundation draft, not any third-party rights. GitHub's automatic license label
is not a guarantee or an authority for the terms.

## Bundled third-party assets

| Asset | Where | License |
| --- | --- | --- |
| Brand icons of the Integrace catalog: the SVG path and colour of an app's icon | `src/integrations/catalog.json` (`icon.source` names `simple-icons@<version>/<slug>`) | [simple-icons](https://github.com/simple-icons/simple-icons), CC0-1.0; an icon simple-icons marks with a license of its own is never bundled |
| Claude's mark on Začínáme's "Přihlásit Claude": the SVG path only, filled in the button's colour | `src/launchpad/index.html` (the sprite's `i-claude`, its source named beside it) | simple-icons@16.35.0 `claude`, CC0-1.0 |
| OpenAI's Blossom on Začínáme's "Přihlásit ChatGPT": the path and frame of `OpenAI-logos(new)/SVGs/OpenAI-black-monoblossom.svg` in the kit (SHA-256 `7be72f1fea831d3ba81a545cee79b7e0ae69449d5d7837c9571ccbfb4aa1e00b`), without its clip groups, which cut nothing | `src/launchpad/index.html` (the sprite's `i-openai`, its source named beside it; its colour pinned in the page's styles) | Not licensed to this repository: a trademark of OpenAI, used under [OpenAI's brand guidelines and usage terms](https://openai.com/brand/) |
| T3 Code's built-in themes Grove, Ocean, Ember and Iris, the palettes of the Environment's theme (root decision 0208): `packages/shared/src/themePalettes.ts` of `Lazurio/t3code` at `v0.1.0-lazurio.2`, byte for byte, with its hashes | `src/theme/vendor/t3code/` (its source and hashes in `src/theme/vendor/README.md`) | MIT, Copyright (c) 2026 T3 Tools Inc.; the licence is `src/theme/vendor/t3code/LICENSE`, byte for byte. The Launchpad's executable carries the projected values; whoever copies them keeps that notice |
| T3 Code's web components, styles and helpers that the Platform's screens stand on (decision F76) | `apps/web`: the files `upstream.json` lists with their hashes, byte for byte but the ones it calls adapted, of T3 Code at the release and commit it names | MIT, Copyright (c) 2026 T3 Tools Inc.; the licence is `apps/web/LICENSE.t3code`, byte for byte |
| The npm packages in the files of those screens: React, Base UI, Effect, `gt-react`, Tailwind's reset, a few icons of Lucide and what they need | the files the Launchpad serves at `/.lazurio/web/`, built into its executable by `apps/web/build.ts` | MIT, but Lucide (ISC, parts MIT) and `class-variance-authority` (Apache-2.0). The build writes the licence of every package it really bundled into `licenses-<hash>.txt` beside those files, and each page links it (`rel="license"`) |
| `mogh_auth_client`, which signs the requests of `lazurio app` to Komodo, with `jwt-decode`, which it needs | built into the `lazurio` executable from the pinned npm package (`src/production/`) | `mogh_auth_client` is MPL-2.0, unchanged; its source is in the package `mogh_auth_client@12.1.0` on npm (`src/`) and at <https://github.com/moghtech/lib>. `jwt-decode` is MIT, Copyright (c) 2015 Auth0, Inc. Komodo's own client is GPL-3.0 and is not used |
| The rules of the Folder skill `ui-craft` (decision F14, addendum of 2026-10-21) | `src/folder/skills.ts` (`uiCraft`) | Newly authored text under Elastic-2.0. Its rules are retold from Emil Kowalski's skills, [github.com/emilkowalski/skills](https://github.com/emilkowalski/skills) at `2d228630ba1446365f614a108cb8252f1feda202` (MIT, Copyright (c) 2026 Emil Kowalski); no file or passage is copied, so the MIT notice is not carried, and the skill credits the source by name. Two easing values (`cubic-bezier(0.23, 1, 0.32, 1)`, `cubic-bezier(0.77, 0, 0.175, 1)`) are quoted as facts |

**OpenAI's Blossom is the one exception to the simple-icons-only rule.** simple-icons
removed OpenAI in 16.0.0 (simple-icons#13944), because OpenAI's brand terms grant a
permission that is not transferable, so no CC0 copy exists. The Organization Admin
(Matěj) approved bundling OpenAI's own mark on 2026-10-16 in the DEV-6665 thread, for
this one place.

- **Source:** OpenAI's brand kit
  <https://cdn.openai.com/brand/OpenAI-Logos-2025.zip> (Last-Modified 2025-02-04, the
  archive's SHA-256 `b2c4cd1e86bbe76bdc4946a72d014efa455240c177f4878fd68cc9b88c71d2ec`),
  its `OpenAI-logos(new)/SVGs/OpenAI-black-monoblossom.svg` and
  `OpenAI-logos(new)/SVGs/OpenAI-white-monoblossom.svg`, which draw the same Blossom
  in black and in white.
- **Terms:** <https://openai.com/brand/> ("Design Guidelines", its Blossom rules and
  "Usage terms", read on 2026-10-16). The Blossom is used exactly as provided, at its
  proportions and with the clear space its frame carries; only in OpenAI's black or
  white, never in a colour of ours (white on the dark primary button, black on a light
  one); only to name ChatGPT, OpenAI's service the button signs in to; never as
  Lazurio's branding and never more prominent than Lazurio's own marks.
- **Scope:** the "Přihlásit ChatGPT" button of Nastavení → Začínáme only. Anything
  else that would show it is a new decision.
- **Not passed on:** OpenAI's permission is non-exclusive and not transferable, and
  the Elastic License 2.0 of this repository does not cover the mark. Whoever copies
  or forks this code needs OpenAI's own permission to use it.
- **Kept current:** OpenAI may change its guidelines or withdraw the permission;
  the mark then changes or goes within a reasonable time, as its terms ask.

Brand names and logos remain the trademarks of their owners; the Launchpad shows
them only to identify the app an Integrace connects or a sign-in leads to (decision
F42, [integrations](integrations.md#icons)).
