# Workspace tabs: an Organization's, or a person's, own arrangement of its modules

Decision: [F32's addendum of 2026-10-16](decisions.md), root decision 0206, and its look of
2026-10-19 (HumanAndMachine-ai/prototypes-lazurio#73). Related: #428 (hide
auxiliary module tiles), #446 (the first proposal, Work / Administration per
browser, whose tabs pattern and tests this builds on). The personal space:
root decision 0261, #751 ([below](#the-personal-space)).

## What a user sees

Apps keeps two sections, Workspace and Productionspace. When the Organization
has arranged its Workspace, its tabs stand at the right end of the Workspace
head as the same switch as Chat · Apps · Automate in the column, 6 px above
the blue rule, while the "Workspace" flag stays flush on the rule:
"Každodenní práce", "Finance", "Sklad". The first tab opens; every module is in
exactly one tab; a module nobody placed is in the first. Favourites stay
first within a tab and pinned in the column. Without an arrangement, or with
fewer than two tabs that have something on this Environment, Workspace looks
as before. The personal space's Workspace shows its own
tabs the same way.

The Organization Owner also sees "Upravit karty" right after the switch and
"Přesunout do karty" in each module's menu. Both lead to the Organization's
modules in its Dashboard. Nobody else sees an editing action.

## Where the arrangement lives

One setting of the Organization (root decision 0194):

```json
"settings": {
  "workspace": {
    "tabs": [
      { "name": "Každodenní práce", "modules": ["mission-control", "deals"] },
      { "name": "Finance", "modules": ["invoices", "pricing"] },
      { "name": "Sklad", "modules": ["stock"] }
    ]
  }
}
```

in the Organization root's `lazurio.organization.json`. The closed tree of
`src/organizations/organization-settings.ts` checks it: 1 to 12 tabs, names of
1 to 40 characters without surrounding spaces and unique with letter case
ignored, module ids as `lazurio.module.v1` writes them, a module in one tab at
most. The catalog reads it with the Organization (`workspaceTabs`), so the
CLI's `organization list --json`, the Launchpad and agents see one
arrangement.

### Options compared

| | Org root setting (selected) | Slot field in `modules.manifest.json` | Dashboard database | Per user in the browser (#446) |
| --- | --- | --- | --- | --- |
| Same for every member | yes | yes | yes | no |
| One truth, versioned and reviewable | yes, Git | yes, Git | no (0194 rejects it) | no |
| Writer | the Dashboard with the Organization Owner's rights (0194 point 2); agents by pull request | pull request only | the Dashboard | each browser |
| Older releases | treat the settings section as invalid and keep the last applied settings | copy the field into the legacy projection | unaffected | unaffected |
| Local Folders, Team Environments | read from the root like every Organization file | same | need the relay | per browser |

The canonical manifest's top level is a closed schema, so a new top-level key
would make every older release refuse the Organization; the `settings` section
was made for this kind of Organization-wide choice and fails safe.

## The personal space

Root decision 0261 (Lazurio/LazurioPlatform#751): the personal Workspace has
the same tabs, arranged by its owner, as the wireframe's note of 2026-10-17
gave it. Only where the arrangement lives differs, because that is ownership:
the personal space has no Organization root, so the same setting lives in
its own root, `personalspace/<login>_GEN3/lazurio.personalspace.json`:

```json
{
  "settings": {
    "workspace": {
      "tabs": [
        { "name": "Osobní", "modules": ["diary", "notes"] },
        { "name": "Podnikání", "modules": ["invoices"] }
      ]
    }
  }
}
```

The file holds `settings` and in it only `workspace`: an Organization's other
settings do not exist for one person's space, so any other key is unknown.
Everything else is the Organization's, in code and not in a copy of it:

- `personalspaceSettings` checks the file by the same `workspace` leaf of the
  closed tree and the same tab rules (`workspaceIssues`), with issues at the
  same JSON Pointers (`/settings/workspace/tabs/…`); an invalid file declares
  no tabs.
- The catalog reads it only from the owner directory this Environment holds
  (#186), by the checkout rule of an Organization's documents (decision F23:
  no link, the operator's own regular file, 1 MiB at most), and carries it
  as the Personalspace group's `workspaceTabs`.
- Apps draws it with the same `workspaceTabs` and the same switch. A tile
  that is no module (a Personal Environment's own AI pool) is in the first
  tab, with every module not placed.
- `lazurio module list personalspace --json` names the tabs as
  `workspaceTabs`, as `lazurio module list <Org> --json` names an
  Organization's.

The owner's agent writes the file as any change of the Personalspace: a task
worktree and a pull request into `<login>/<login>_GEN3` (manual, working
here, section Modules). There is no "Upravit karty" or "Přesunout do karty"
for the personal space (`workspaceTabsTarget` is null): it has no Dashboard,
and an editor in Apps is a step of its own. A tab is navigation and context:
it grants no access, shares nothing, and an explicit dependency between
modules may cross tabs. A future transfer of modules into an Organization
chooses modules explicitly; a tab is at most its suggested selection.

## How a change travels

1. The Organization Owner clicks "Přesunout do karty" or "Upravit karty" and arranges the
   tabs in the Dashboard (Nastavení Organizace → Moduly).
2. The Dashboard plans the exact change of `settings.workspace`, the Organization
   Owner approves it, and the Dashboard writes it to `main` with the Organization Owner's own
   GitHub rights, with the blob's sha so a concurrent change is refused, then
   reads it back (the existing settings editor, `docs/organization-settings.md`
   §7 in the Dashboard).
3. Every Environment shows it once its Organization root has the new `main`:
   today after content synchronization; with relay delivery (below) within
   about two minutes.

## Failure modes

| Case | Result |
| --- | --- |
| The section breaks the contract (duplicate name, a module in two tabs, a 41-character name) | No tabs; the Workspace is one list, every module still there |
| A tab names modules that are not on this Environment | No tile for them; a tab left without any tile is not shown |
| A new module | Lands in the first tab until the Organization Owner places it |
| The Organization Owner's GitHub answer is late or fails | No editing actions (fail closed); everyone still sees the tabs |
| The Organization has no Dashboard page in the shell document | No editing actions |
| An older Dashboard or Environment meets `workspace.tabs` | The whole section is invalid to it; it keeps the settings it applied last. Rollout order below avoids it |

## Rollout order and next steps

1. Lazurio Core: `workspace.tabs` in `organization-settings-lib.mjs` and the
   schema's `$defs.organizationSettings`, upstream of this contract (root
   decision 0206, HumanAndMachines/Lazurio#561).
2. This Platform change, released to the Organization's Environments.
3. Dashboard: validate the key, deliver it, and an editor in Nastavení
   Organizace → Moduly (create, rename, reorder, delete tabs; place modules),
   reached by `?tab=modules&focus=workspace-tabs[&module=<id>]`.
4. Only then does an Organization declare tabs.
5. Relay delivery (F45): the Launchpad prefers the recorded, delivered value
   on an Organization's Environment, so the change shows within minutes.

## Open questions

- Does the Organization Owner arrange the tabs in the Dashboard (recommended, one writer),
  or directly in Apps? Moving in Apps would need either an Apps draft that
  the Dashboard publishes, or an amendment of root decision 0194 point 2.
- The first tab's suggested name when an Organization Owner starts arranging: "Hlavní".
- Who besides the Organization Owner may arrange: Module Maintainers, as with "Přístup k modulu"?
- #428 (hiding auxiliary modules) is served by a tab such as "Správa"; a
  separate "hidden" state is not part of this.
