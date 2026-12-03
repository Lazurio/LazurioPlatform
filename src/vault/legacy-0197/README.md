# Frozen: the 0197 pilot vault, read only

Root decision 0198 gives every Environment its own vault (decision F53 in
`docs/decisions.md`, the core in `../flow.ts`). A few Environments were connected
earlier the 0197 way (decision F43): an account `vaultwarden@<Environment address>`
that a user invited into a collection of their own organization, the collection
recorded by its ID beside the account in
`${XDG_STATE_HOME:-~/.local/state}/lazurio/vault/<vault host>/<Environment address>/`.

This folder keeps exactly those Environments working, read only and as before, while
their Machine handover names no `vault`:

- `context.ts` says where such an account is, derived as F43 derived it: the vault
  from `network.headscale_server_url`, the address from the hosted entry.
- `pilot.ts` reads it: the status (connected, revoked, unreachable or failed), the one
  shared session unlocked for agents (`lazurio vault env`), and the runtime secrets of
  decision F46 from the recorded collection, under F46's rule of 0197 (only the
  owning Organization's applications; never a Personalspace module).

Nothing here connects an Environment, registers an account, confirms a member, adopts
a collection by its name or disconnects, and nothing of the pilot is written but the
shared session. When the handover gains `vault`, the Environment's own vault is set up
with the new account in a directory of its own, and this pilot's directory stays
untouched for the move of its items (DEV-6631 task 649).

A personal Environment whose pilot was never connected (`pilotConnected` is false)
connects its user's own Bitwarden instead (root decision 0203 point 7,
`../connection.ts`). A personal Environment's connected pilot keeps working as above
until its user switches it to their own Bitwarden in Apps → Vault, on an explicit
confirmation (proposed, F53's addendum of 2026-12-03): from then on its
`connection.json` records `pilot0197: "ended"` and the host never reads this pilot
again. Nothing here changes for that: the switch is `../connection.ts` and
`../host.ts`, the pilot's items stay in the old vault and its directory is left
untouched. A Team's, a work or an Automated Environment's pilot has no such switch.

## Deletion condition

A personal Environment's handover never carries `vault`: Machines' handover v2
leaves the member out for personal VMs, whose vault is their user's own Bitwarden
(root decision 0203 point 7). So the condition differs by kind (proposed with F53's
addendum of 2026-12-03, pending the product owner's decision). Delete this folder
when both hold:

1. every work, Team and Automated Environment's handover carries `vault`, and
   DEV-6631 task 649 has moved those pilots' items into each Environment's own
   vault; and
2. no personal Environment reads its pilot any more: each has ended it (its
   `connection.json` records `pilot0197: "ended"`) or is gone. Task 649 does not
   apply to personal Environments: their items stay in the old vault, and the user
   copies what the agents need themselves.

Deleting it means removing this folder, the `pilotContextOf` and `pilotConnected`
fallbacks in `../host.ts` (with `personalVault` and the `HostPilotContext` type),
the `context.kind === "pilot"` branches, the `endPilot` confirmation in
`../connection.ts` and its route, and the `PilotContext` member of
`VaultHost.context` in `../flow.ts` together with the pilot's branch of
`vaultAnswer` there (which `vaultStatus` and the Apps column's Trezor read), the
page's `endsPilot` section, and the pilot tests (`tests/vault-pilot.test.ts` and
the pilot cases of `tests/vault-connection.test.ts`, `tests/vault-host.test.ts`,
`tests/launchpad-vault-connect.test.ts` and `tests/vault-page-view.test.ts`).
`connection.json` keeps reading `pilot0197: "ended"`, which then only means
"waiting for the user's Bitwarden". Nothing else depends on it.
