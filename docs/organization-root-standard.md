# Organization Root Standard

A new or converted GEN4 root is a private `<Organization>_GEN4` repository
(0251). The Folder supplies common instructions. The root tells an agent
what this Organization does, where to work and who decides.

## Requirements

**Review** means the root's reviewers check the change. Retired IDs OR-07
through OR-10 and OR-12 stay unused. The
[Organization contract](organization-contract.md) defines the manifest
readers. This standard adds requirements for GEN4.

| ID | What belongs in the root | Enforced by |
| --- | --- | --- |
| OR-01 | `lazurio.organization.json` declares `kind: organization` and resolves as `current` and executable. | `lazurio organization check`. |
| OR-02 | `organization.forge_binding.locator` names the owner and `root_repository.locator` names this repository. A folder name or suffix cannot prove identity. | `declaresRoot` during installation, `lazurio organization check` in GitHub Actions. Review checks naming and visibility. |
| OR-03 | Only the Organization manifest and `modules.manifest.json` describe the Organization and its repository slots. No GEN3 projection or compatibility fields. | `lazurio organization check` ([below](#cli-contract)). |
| OR-04 | Keep plans and tasks in Mission Control, issues on GitHub. Omit local ledgers, snapshots and generated views. | Review |
| OR-05 | Use `settings.integrations` and the Environment's Executor. Keep credentials and integration catalogues out of Git. | Review |
| OR-06 | Put shared procedures only in `.agents/skills/<name>/SKILL.md` (0249 §11). No skills index or manifest. Ignore the local `.claude/skills` link. `CLAUDE.md` imports only `AGENTS.md`. | `lazurio organization check` for the import and the skill headers. Review for the rest. |
| OR-11 | Remove code and instructions kept solely for GEN2 or GEN3. Preserve historical decisions. | Review |
| OR-13 | Use the template once. No synchronization, managed blocks, template metadata, Lazurio code, tests or toolchain. The Organization may maintain its own procedures in `manual/` and scripts in `scripts/`. Lazurio never checks or runs those scripts. | Review |
| OR-14 | In `AGENTS.md` describe the work, who decides, where to find things, who reviews and merges, when to plan, local boundaries and which procedure to use. Put the map in a one-page `README.md`. Use Custom Instructions for personal preferences. | `lazurio organization check` for the size of `AGENTS.md`. Review for the rest. |
| OR-15 | Keep one caller for [Lazurio CI](#ci). The Organization may add its own workflows on any system. | Review and GitHub Actions |
| OR-16 | Keep repository defaults in `.gitignore`, `.gitattributes` and `.editorconfig`. Ignore nested checkouts, including `workspace/` and `productionspace/`. Add `docs/decisions/`, `GLOSSARY.md` and skills as needed. | Review, Git and editors |
| OR-17 | Name the reviewers in `.github/CODEOWNERS`. Enforce their review with branch rules where the GitHub plan has them for private repositories. GitHub Free has neither there: the file only says who reviews, the agreement in `AGENTS.md` holds, and whoever may write can bypass it (0232). Instructions and skills grant no access (0234, 0245, 0266). | GitHub permissions, and branch rules where the plan has them. Otherwise the agreement. Review verifies the setup. |

Applications, their data and the Design System live in separate repositories.
The Organization's Brain is a separate private `brain` repository (0046,
decided, not yet deployed). It holds no binding procedures.

## The template

Review verifies that `OrganizationTemplate_GEN4` has placeholders, unverified
bindings, `kind: template` and five `planned_slot` paths:
`workspace/knowledgebase`, `mission-control`, `mission-control/db`,
`design-system` and `infra`. It ships no skills or glossary. At creation,
fill in both manifests, the two guides and review ownership. Activate slots
in place when their repositories exist. Use the same check after conversion.
[`lazurio organization create --plan`](organization-founding.md) shows a new
Organization's root filled in, with everything founded around it.

## CLI contract

Run `lazurio organization check [directory] [--json]` read-only, defaulting
to the current directory. The checks below (`src/organizations/root-standard.ts`)
apply to a root whose `root_repository.locator` ends in `_GEN4` and to every
template, to both kinds unless stated otherwise. They separate validation from
execution. Any other root is GEN3 and keeps the answer it had: the resolver's
state, issues and execution flag, no `findings[]`, and an exit code that follows
the flag. `--write` and the projection digest belong to GEN3 roots only and are
invalid usage here. `src/organizations/root-generation.ts` alone tells the
generations apart and goes once the last Organization is converted.

| Input | Result |
| --- | --- |
| Both manifests | Error on reader failure, a state other than `current`, or a non-executable Organization. An invalid `settings` section and a slot the inventory reader leaves out are reader failures too. A valid template passes with `executable: false`, and the text says that a template was checked. Never start it. |
| Each slot | Warn when an active slot, or one without a status, names no GitHub repository, and when `teams` names a Team that the Organization manifest does not declare. Such a slot is unfinished, but every reader takes it and `module create` founds the repository of an active slot. A `planned_slot` needs no repository. A slot with `default_team: false` and no `teams`, `workspaces` or `workspace` belongs to no Team ([Launchpad development](launchpad-development.md)). Nothing writes it yet: a release that does not know it shows the default Team, so it is written only where every reader of the Organization knows it. |
| Organization in GitHub Actions | Require `GITHUB_REPOSITORY` as `owner/repo`. Compare it and its owner to OR-02, ignoring case. Missing, malformed or different values are errors. Outside Actions skip only the live comparison. |
| GEN3 residue | Error on `company.gen3.json`, any `compatibility`, `legacy_projection`, nonempty `extensions.legacy`, inventory `organization_generation: gen3`, `schema_version: modules.manifest.v3` or a repository locator or slot path pointing to a `_GEN3` root: a `root_repository.locator` that ends in `_GEN3`, a slot's remote `<owner>/<owner>_GEN3` or a shared Module's folder `workspace/<home>_GEN3/`. A repository of another kind may keep `_GEN3` in its name, such as a template. Check fields, never prose or scripts. |
| `CLAUDE.md` | Require exactly `@AGENTS.md` with at most one final LF. Anything else is an error. |
| Each skill directory | Use `src/folder/read-skills.ts`. Require a readable `SKILL.md` with a leading YAML block between `---` lines and nonblank string `name` and `description`. Check the explicit name before the reader substitutes the directory name. A directory without `SKILL.md` and a missing or invalid header are errors, so files that skills share belong inside one of them. Files beside the directories are not checked. No skills is valid. |
| Root `AGENTS.md` | Count UTF-8 bytes including newlines. Up to 8,000 passes silently. 8,001–32,768 gives one warning. Above 32,768 gives an error. |

Missing or unreadable required files are errors. Report each finding with
severity, stable code, relative path, JSON Pointer where relevant and a
short reason. Include the observed byte count for size findings. Show the
same findings in text and as `findings[]` in the JSON answer. Exit 1 for
any error, 0 otherwise (including warnings alone), 2 for invalid usage.

Schema v1 and its parser require `extensions.legacy` only in a GEN3 root. Omit
`extensions` from a GEN4 root once every Environment that holds it runs a
Lazurio release with this reader: an older one refuses a manifest without
`extensions.legacy: {}`. A shared Module is at `workspace/<home>_GEN4/<mount>`,
with its optional `/db` child, in a GEN4 root and at `workspace/<home>_GEN3/<mount>`
in a GEN3 one. The root that declares the slot decides, whatever the generation
of the home Organization's own root. Neither root accepts the other's folder.

## CI

`.github/workflows/check.yml` calls
`Lazurio/LazurioPlatform/.github/workflows/organization-check.yml@main`
on every pull request and push to `main`. Cancel superseded PR runs.
Grant only `contents: read`. Pass no secrets or inputs.

The shared `workflow_call` job runs on Ubuntu with a ten-minute
timeout. Check out the caller's event revision without persisted credentials.
Use GitHub's caller repository ID to allow template mode only in the template
repository. Fail a kind mismatch. Install an exact released Lazurio CLI
version chosen in the shared workflow. Run `lazurio organization check . --json`
at the checkout root. Surface each finding as an annotation. Fail on setup
failure, invalid output or a nonzero exit. Warnings alone leave the job green.
